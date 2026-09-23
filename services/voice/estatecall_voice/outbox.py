"""Durable final transcript delivery. Credentials are never persisted here."""
import asyncio
import json
import sqlite3
from pathlib import Path
import httpx

class Outbox:
    def __init__(self, path: str, crm_url: str, secret: str):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.active: set[str] = set()
        self.db = sqlite3.connect(path)
        self.db.execute('CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, payload TEXT NOT NULL)')
        self.db.commit()
        self.client = httpx.AsyncClient(base_url=crm_url.rstrip('/'), headers={'Authorization': f'Bearer {secret}'}, timeout=10, follow_redirects=False)

    def put(self, session_id: str, payload: dict):
        self.db.execute('INSERT OR REPLACE INTO events VALUES (?, ?)', (session_id, json.dumps(payload)))
        self.db.commit()

    async def send(self, session_id: str, payload: dict):
        response = await self.client.post(f'/api/voice/runtime/{session_id}/events', json=payload)
        response.raise_for_status()

    async def flush(self):
        for session_id, payload in self.db.execute('SELECT id, payload FROM events LIMIT 100').fetchall():
            if session_id in self.active:
                continue
            try:
                await self.send(session_id, json.loads(payload))
            except httpx.HTTPError:
                continue
            self.db.execute('DELETE FROM events WHERE id = ? AND payload = ?', (session_id, payload))
            self.db.commit()

    async def run(self):
        while True:
            await self.flush()
            await asyncio.sleep(5)

    async def close(self):
        await self.client.aclose()
        self.db.close()
