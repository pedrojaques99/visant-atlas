# Visant Atlas no modo nuvem: um workspace por conta da Visant, dentro do volume /data.
# docker build -t visant-atlas . && docker run -p 5208:5208 -v atlas-data:/data \
#   -e ATLAS_URL_PUBLICA=https://atlas.example.com -e ATLAS_SEGREDO=<32+ caracteres aleatórios> visant-atlas
#
# Variáveis:
#   ATLAS_MODO           nuvem (padrão desta imagem); local = o Atlas de uma pessoa só
#   NUVEM_DIR            onde ficam os workspaces e as sessões (padrão /data, o volume)
#   ATLAS_URL_PUBLICA    endereço público, sem barra no fim; a volta do login é <isso>/api/auth/callback/visant (obrigatória)
#   ATLAS_SEGREDO        chave que cifra os tokens da conta em repouso (obrigatória; trocar = todo mundo entra de novo)
#   VISANT_API           API da Visant (padrão https://api.visantlabs.com)
#   PORT                 porta (padrão 5208)
#   ATLAS_COTA_MB        tamanho máximo de um workspace (padrão 50)
#   ATLAS_MAX_UPLOAD_MB  tamanho máximo de um pedido (padrão 2)
#   ATLAS_TAXA_MIN       pedidos de API por conta por minuto (padrão 300)
#   ATLAS_PROXY_CONFIAVEL quantos proxies confiáveis há na frente (padrão desta imagem 1: Coolify/Traefik); o IP de quem
#                        pede é o X-Forwarded-For nessa posição, contando da direita. 0 = o IP do socket
FROM node:22-slim
ENV NODE_ENV=production ATLAS_MODO=nuvem NUVEM_DIR=/data PORT=5208 ATLAS_PROXY_CONFIAVEL=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY . .
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME ["/data"]
EXPOSE 5208
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5208)+'/api/saude').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.mjs"]
