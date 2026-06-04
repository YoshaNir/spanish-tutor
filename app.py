#!/usr/bin/env python3
"""Spanish Tutor AI — FastAPI backend"""

import os
import json
import re
import sqlite3
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional

import anthropic
import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

BASE_DIR = Path(__file__).parent
DB_PATH  = BASE_DIR / "data" / "spanish_tutor.db"
CFG_PATH = BASE_DIR / "data" / "config.json"
STATIC   = BASE_DIR / "static"

app = FastAPI(title="Spanish Tutor AI")
app.mount("/static", StaticFiles(directory=str(STATIC)), name="static")

# ── DB helpers ────────────────────────────────────────────────────────────────

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    DB_PATH.parent.mkdir(exist_ok=True)
    conn = get_db()
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            started_at TEXT NOT NULL,
            ended_at TEXT,
            session_type TEXT NOT NULL,
            level TEXT DEFAULT 'beginner',
            total_messages INTEGER DEFAULT 0,
            overall_score REAL
        );
        CREATE TABLE IF NOT EXISTS messages (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL,
            timestamp TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            corrections TEXT,
            score REAL,
            FOREIGN KEY (session_id) REFERENCES sessions(id)
        );
        CREATE TABLE IF NOT EXISTS weaknesses (
            category TEXT PRIMARY KEY,
            description TEXT,
            error_count INTEGER DEFAULT 1,
            last_seen TEXT,
            examples TEXT DEFAULT '[]'
        );
        CREATE TABLE IF NOT EXISTS exam_results (
            id TEXT PRIMARY KEY,
            timestamp TEXT NOT NULL,
            total_questions INTEGER,
            correct_answers INTEGER,
            score REAL,
            areas TEXT,
            details TEXT
        );
        CREATE TABLE IF NOT EXISTS user_profile (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        INSERT OR IGNORE INTO user_profile (key, value) VALUES
            ('level',  'beginner'),
            ('name',   'Student'),
            ('streak', '0'),
            ('last_date', '');
    """)
    conn.commit()
    conn.close()

init_db()

# ── Config (API key) ──────────────────────────────────────────────────────────

def get_api_key() -> str:
    key = os.environ.get("ANTHROPIC_API_KEY", "")
    if key:
        return key
    if CFG_PATH.exists():
        try:
            return json.loads(CFG_PATH.read_text()).get("api_key", "")
        except Exception:
            pass
    return ""

def save_api_key(key: str):
    cfg = {}
    if CFG_PATH.exists():
        try:
            cfg = json.loads(CFG_PATH.read_text())
        except Exception:
            pass
    cfg["api_key"] = key
    CFG_PATH.write_text(json.dumps(cfg))

# ── Profile & weaknesses ──────────────────────────────────────────────────────

def get_profile():
    conn = get_db()
    rows = conn.execute("SELECT key, value FROM user_profile").fetchall()
    conn.close()
    return {r["key"]: r["value"] for r in rows}

def get_weaknesses(limit=10):
    conn = get_db()
    rows = conn.execute(
        "SELECT * FROM weaknesses ORDER BY error_count DESC LIMIT ?", (limit,)
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]

def record_weakness(category: str, description: str, example: str):
    conn = get_db()
    row = conn.execute("SELECT * FROM weaknesses WHERE category=?", (category,)).fetchone()
    if row:
        examples = json.loads(row["examples"] or "[]")
        if example and example not in examples:
            examples = (examples + [example])[-5:]
        conn.execute(
            "UPDATE weaknesses SET error_count=error_count+1, last_seen=?, examples=? WHERE category=?",
            (datetime.now().isoformat(), json.dumps(examples), category)
        )
    else:
        conn.execute(
            "INSERT INTO weaknesses (category, description, error_count, last_seen, examples) VALUES (?,?,1,?,?)",
            (category, description, datetime.now().isoformat(), json.dumps([example] if example else []))
        )
    conn.commit()
    conn.close()

def get_history(session_id: str, limit=10):
    conn = get_db()
    rows = conn.execute(
        "SELECT role, content FROM messages WHERE session_id=? ORDER BY timestamp DESC LIMIT ?",
        (session_id, limit)
    ).fetchall()
    conn.close()
    return list(reversed([dict(r) for r in rows]))

def save_message(session_id, role, content, corrections=None, score=None):
    conn = get_db()
    conn.execute(
        "INSERT INTO messages (id, session_id, timestamp, role, content, corrections, score) VALUES (?,?,?,?,?,?,?)",
        (str(uuid.uuid4()), session_id, datetime.now().isoformat(), role, content,
         json.dumps(corrections) if corrections else None, score)
    )
    conn.execute("UPDATE sessions SET total_messages=total_messages+1 WHERE id=?", (session_id,))
    conn.commit()
    conn.close()

# ── Prompt builders ───────────────────────────────────────────────────────────

def tutor_system(profile: dict, weaknesses: list) -> str:
    level = profile.get("level", "beginner")
    name  = profile.get("name", "Student")
    w_txt = ""
    if weaknesses:
        items = [f"- {w['category']}: {w['description'] or 'needs practice'}" for w in weaknesses[:5]]
        w_txt = "\n\nKnown weaknesses to gently address:\n" + "\n".join(items)

    guidance = {
        "beginner":     "Use simple vocabulary, mostly present tense. Always give English translations.",
        "intermediate": "Use varied tenses, moderate vocabulary. Translate only unclear phrases.",
        "advanced":     "Use complex grammar, rich idioms. Stay mostly in Spanish."
    }.get(level, "Use simple vocabulary.")

    return f"""You are "Maestra Sol", a warm, expert Spanish tutor.
Student: {name} | Level: {level.upper()}{w_txt}

Level guidance: {guidance}

ALWAYS respond with valid JSON only — no extra text before or after:
{{
  "response": "Your Spanish response (with in-line gentle corrections if needed)",
  "translation": "English translation of your response",
  "corrections": [
    {{
      "original": "what student said wrong",
      "corrected": "correct Spanish",
      "explanation": "brief English explanation",
      "category": "grammar|vocabulary|conjugation|gender|pronunciation|spelling|other"
    }}
  ],
  "score": 0.85,
  "encouragement": "Short English encouragement",
  "tip": "Optional one-line Spanish tip"
}}

Rules:
- Respond naturally in Spanish first, then provide the JSON.
- Score 0.0–1.0 based on correctness (1.0 = perfect).
- Focus on the 1–3 most important errors only.
- If the student writes in English, gently ask them to try in Spanish."""

def exam_system(profile: dict, weaknesses: list) -> str:
    level  = profile.get("level", "beginner")
    w_cats = [w["category"] for w in weaknesses[:5]]
    focus  = f"Focus extra questions on: {', '.join(w_cats)}" if w_cats else "Cover topics evenly."
    return f"""You are a Spanish exam generator.
Student level: {level.upper()}. {focus}

Return ONLY valid JSON — no text outside the JSON:
{{
  "title": "Adaptive Spanish Exam",
  "level": "{level}",
  "questions": [
    {{
      "id": 1,
      "type": "multiple_choice",
      "category": "vocabulary",
      "question": "Question text",
      "options": ["A. option","B. option","C. option","D. option"],
      "correct_answer": "A. option",
      "explanation": "Why this is correct",
      "difficulty": "easy"
    }},
    {{
      "id": 2,
      "type": "fill_blank",
      "category": "conjugation",
      "question": "Complete: Yo ___ (hablar) español.",
      "correct_answer": "hablo",
      "explanation": "First person singular of hablar",
      "difficulty": "easy"
    }},
    {{
      "id": 3,
      "type": "translation",
      "category": "translation",
      "question": "Translate to Spanish: I want to learn Spanish.",
      "correct_answer": "Quiero aprender español.",
      "explanation": "querer + infinitive",
      "difficulty": "easy"
    }},
    {{
      "id": 4,
      "type": "conversation_sim",
      "category": "conversation",
      "question": "How would you greet someone formally in Spanish?",
      "sample_answer": "Buenos días / Buenas tardes. ¿Cómo está usted?",
      "key_phrases": ["buenos días","buenas tardes","¿cómo está"],
      "difficulty": "easy"
    }}
  ]
}}

Generate exactly 8 varied questions. Mix all 4 types. Target {level} level.
Weight toward: {w_cats if w_cats else 'all topics'}."""

def eval_system() -> str:
    return """You are a Spanish exam grader. Evaluate each answer fairly.
Return ONLY valid JSON:
{
  "results": [
    {
      "question_index": 0,
      "category": "grammar",
      "is_correct": true,
      "score": 1.0,
      "feedback": "Great! Correct.",
      "correct_answer": "hablo"
    }
  ],
  "total_score": 0.75,
  "summary": "You scored 6/8. Good effort!",
  "strengths": ["vocabulary"],
  "areas_to_improve": ["conjugation"],
  "recommendations": ["Review -ar verb conjugations in present tense"]
}
For fill_blank and translation: accept close alternatives. For conversation_sim: check for key_phrases."""

# ── Pydantic models ───────────────────────────────────────────────────────────

class ChatMsg(BaseModel):
    session_id: str
    message: str

class StartSession(BaseModel):
    session_type: str = "conversation"

class ProfileUpdate(BaseModel):
    level: Optional[str] = None
    name:  Optional[str] = None

class ApiKeyBody(BaseModel):
    api_key: str

# ── Routes ────────────────────────────────────────────────────────────────────

@app.get("/")
async def home():
    return HTMLResponse(content=(STATIC / "index.html").read_text())

@app.get("/api/health")
async def health():
    return {"status": "ok", "api_key_set": bool(get_api_key())}

@app.get("/api/profile")
async def profile_get():
    profile    = get_profile()
    weaknesses = get_weaknesses()
    conn = get_db()
    sessions = conn.execute("SELECT COUNT(*) c FROM sessions WHERE ended_at IS NOT NULL").fetchone()["c"]
    avg = conn.execute("SELECT AVG(score) a FROM exam_results WHERE timestamp > datetime('now','-30 days')").fetchone()["a"]
    conn.close()
    return {"profile": profile, "weaknesses": weaknesses, "total_sessions": sessions, "avg_score": avg or 0}

@app.post("/api/profile")
async def profile_update(data: ProfileUpdate):
    conn = get_db()
    if data.level:
        conn.execute("UPDATE user_profile SET value=? WHERE key='level'", (data.level,))
    if data.name:
        conn.execute("UPDATE user_profile SET value=? WHERE key='name'",  (data.name,))
    conn.commit()
    conn.close()
    return {"success": True}

@app.post("/api/config/apikey")
async def set_apikey(body: ApiKeyBody):
    save_api_key(body.api_key.strip())
    return {"success": True}

@app.post("/api/session/start")
async def session_start(data: StartSession):
    sid = str(uuid.uuid4())
    profile = get_profile()
    today = datetime.now().date().isoformat()
    conn = get_db()
    conn.execute(
        "INSERT INTO sessions (id, started_at, session_type, level) VALUES (?,?,?,?)",
        (sid, datetime.now().isoformat(), data.session_type, profile.get("level", "beginner"))
    )
    last = conn.execute("SELECT value FROM user_profile WHERE key='last_date'").fetchone()
    if last and last["value"] != today:
        conn.execute("UPDATE user_profile SET value=value+1 WHERE key='streak'")
    conn.execute("UPDATE user_profile SET value=? WHERE key='last_date'", (today,))
    conn.commit()
    conn.close()
    return {"session_id": sid}

@app.post("/api/session/end")
async def session_end(data: dict):
    conn = get_db()
    conn.execute("UPDATE sessions SET ended_at=? WHERE id=?",
                 (datetime.now().isoformat(), data.get("session_id")))
    conn.commit()
    conn.close()
    return {"success": True}

@app.post("/api/conversation")
async def conversation(data: ChatMsg):
    key = get_api_key()
    if not key:
        raise HTTPException(400, "API key not set — go to Settings")
    client = anthropic.Anthropic(api_key=key)
    profile    = get_profile()
    weaknesses = get_weaknesses()
    history    = get_history(data.session_id, 8)

    messages = [{"role": m["role"], "content": m["content"]} for m in history]
    messages.append({"role": "user", "content": data.message})
    save_message(data.session_id, "user", data.message)

    resp = client.messages.create(
        model="claude-sonnet-4-6",
        max_tokens=800,
        system=tutor_system(profile, weaknesses),
        messages=messages
    )
    raw = resp.content[0].text
    try:
        m = re.search(r"\{.*\}", raw, re.DOTALL)
        parsed = json.loads(m.group() if m else raw)
    except Exception:
        parsed = {"response": raw, "translation": "", "corrections": [], "score": 0.5,
                  "encouragement": "Keep going!", "tip": None}

    save_message(data.session_id, "assistant", parsed.get("response", ""),
                 parsed.get("corrections"), parsed.get("score"))

    for c in parsed.get("corrections", []):
        record_weakness(
            c.get("category", "other"),
            c.get("explanation", ""),
            f"{c.get('original','')} → {c.get('corrected','')}"
        )
    return parsed

@app.post("/api/exam/generate")
async def exam_generate(data: dict = None):
    key = get_api_key()
    if not key:
        raise HTTPException(400, "API key not set — go to Settings")
    client = anthropic.Anthropic(api_key=key)
    profile    = get_profile()
    weaknesses = get_weaknesses()

    resp = client.messages.create(
        model="claude-sonnet-4-6",
        max_tokens=2500,
        system=exam_system(profile, weaknesses),
        messages=[{"role": "user", "content": "Generate my adaptive Spanish exam now."}]
    )
    raw = resp.content[0].text
    m = re.search(r"\{.*\}", raw, re.DOTALL)
    return json.loads(m.group() if m else raw)

@app.post("/api/exam/evaluate")
async def exam_evaluate(data: dict):
    key = get_api_key()
    if not key:
        raise HTTPException(400, "API key not set — go to Settings")
    client = anthropic.Anthropic(api_key=key)

    questions = data.get("questions", [])
    answers   = data.get("answers", {})
    items = [
        {
            "question":       q["question"],
            "type":           q["type"],
            "category":       q["category"],
            "correct_answer": q.get("correct_answer") or q.get("sample_answer", ""),
            "key_phrases":    q.get("key_phrases", []),
            "user_answer":    answers.get(str(q["id"]), "")
        }
        for q in questions
    ]

    resp = client.messages.create(
        model="claude-sonnet-4-6",
        max_tokens=1500,
        system=eval_system(),
        messages=[{"role": "user", "content": f"Evaluate:\n{json.dumps(items, indent=2)}"}]
    )
    raw = resp.content[0].text
    m = re.search(r"\{.*\}", raw, re.DOTALL)
    result = json.loads(m.group() if m else raw)

    conn = get_db()
    conn.execute(
        "INSERT INTO exam_results (id, timestamp, total_questions, correct_answers, score, areas, details) VALUES (?,?,?,?,?,?,?)",
        (str(uuid.uuid4()), datetime.now().isoformat(), len(questions),
         round(result.get("total_score", 0) * len(questions)),
         result.get("total_score", 0),
         json.dumps(result.get("areas_to_improve", [])),
         json.dumps(result))
    )
    conn.commit()
    conn.close()

    for area in result.get("areas_to_improve", []):
        record_weakness(area.lower(), f"Needs improvement in {area}", "")

    return result

@app.get("/api/progress")
async def progress():
    conn = get_db()
    exams = [dict(r) for r in conn.execute(
        "SELECT timestamp, score, total_questions, correct_answers, areas FROM exam_results ORDER BY timestamp DESC LIMIT 15"
    ).fetchall()]
    sessions = [dict(r) for r in conn.execute(
        "SELECT started_at, session_type, total_messages FROM sessions WHERE ended_at IS NOT NULL ORDER BY started_at DESC LIMIT 10"
    ).fetchall()]
    weaknesses = [dict(r) for r in conn.execute(
        "SELECT category, error_count, description FROM weaknesses ORDER BY error_count DESC LIMIT 8"
    ).fetchall()]
    conn.close()
    return {"exams": exams, "sessions": sessions, "weaknesses": weaknesses}

if __name__ == "__main__":
    print("🇪🇸  Spanish Tutor AI starting on http://127.0.0.1:8765")
    uvicorn.run(app, host="127.0.0.1", port=8765, log_level="warning")
