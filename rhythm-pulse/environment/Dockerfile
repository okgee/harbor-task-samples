FROM python:3.12-slim

# Build-time only: Pillow (verifier pixel reads) + Playwright 1.49.1 + Chromium so the verifier can drive a real
# browser. Runtime network is disabled (network_mode = "no-network"); nothing here needs the network at verify time.
# Playwright browsers live under /root/.cache/ms-playwright and must NOT be removed.
# Deps are listed explicitly (bookworm package names) because `playwright install-deps` pulls
# retired font packages (ttf-unifont / ttf-ubuntu-font-family) and fails on current python:3.12-slim.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      fonts-liberation fonts-unifont fonts-noto-color-emoji \
      libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 \
      libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libpango-1.0-0 libcairo2 libasound2 \
      libatspi2.0-0 libx11-6 libxcb1 libxext6 libdbus-1-3 libglib2.0-0 libexpat1 \
 && rm -rf /var/lib/apt/lists/* \
 && pip install --no-cache-dir playwright==1.49.1 pillow==10.4.0 \
 && python -m playwright install chromium \
 && rm -rf /root/.cache/pip

# Node is not required at run time (the game is three static files); it is here so `tests/test-invariants.cjs`
# can be re-run inside the image if wanted. The verifier itself only needs python + chromium.
RUN apt-get update \
 && apt-get install -y --no-install-recommends nodejs \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace
COPY app/ /workspace/app/
RUN chmod -R a+rwx /workspace
CMD ["bash"]
