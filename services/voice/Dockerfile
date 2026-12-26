FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 NLTK_DATA=/opt/nltk_data
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
COPY services/voice/requirements.txt services/voice/constraints.txt ./
RUN pip install --no-cache-dir -c constraints.txt -r requirements.txt && python -m nltk.downloader -d /opt/nltk_data punkt_tab
COPY services/voice/estatecall_voice ./estatecall_voice
COPY LICENSE THIRD_PARTY_NOTICES.md /app/
RUN useradd --uid 10001 --create-home voice && mkdir /data && chown voice:voice /data
USER voice
EXPOSE 8080
CMD ["uvicorn", "estatecall_voice.app:app", "--host", "0.0.0.0", "--port", "8080", "--workers", "1", "--no-access-log"]
