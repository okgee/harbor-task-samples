FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76
RUN pip install --no-cache-dir "pytest==8.3.4"
WORKDIR /workspace
COPY app/ /workspace/app/
RUN useradd --create-home --shell /bin/bash agent \
 && chown -R agent:agent /workspace \
 && chmod -R a+rX /workspace
USER agent
WORKDIR /workspace/app
CMD ["bash"]
