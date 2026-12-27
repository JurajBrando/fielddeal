# What works behind AgentSDR: the lead finder and the lead desk (finder.py). Private: only AgentSDR talks to it.
FROM python:3.12-slim
RUN useradd --system --uid 1001 --home-dir /data suite
WORKDIR /opt/finder
COPY requirements.txt desk-requirements.txt ./
RUN python -m venv venv && venv/bin/pip install --no-cache-dir -r requirements.txt
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
RUN pip install --no-cache-dir -r desk-requirements.txt && playwright install --with-deps --only-shell chromium && rm -rf /var/lib/apt/lists/*
COPY finder.py start.sh ./
COPY desk ./desk
COPY engine ./engine
ENV OUTFIND=/opt/finder/venv/bin/outfind FINDER_DATA=/data PORT=8070 BIND=:: PYTHONUNBUFFERED=1 FILES_DIR=/data/files
EXPOSE 8070
CMD ["sh", "/opt/finder/start.sh"]
