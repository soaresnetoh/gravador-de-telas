# openai-edge-tts com o edge-tts atualizado: a imagem oficial (travisvn, 2026-02) traz o edge-tts 7.2.7,
# que passou a levar 403 da Microsoft. A 7.3.1+ funciona. Se o 403 voltar, rode: docker compose build --no-cache
FROM travisvn/openai-edge-tts:latest
RUN pip install --no-cache-dir --upgrade "edge-tts>=7.3.1"
