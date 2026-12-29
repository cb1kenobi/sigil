# The image the site runs from. It is copied to the root of the `deploy` branch,
# where `.github/workflows/website.yml` has already built the site into `app/`,
# so building it only copies files. It does not build from a checkout of `main`.
FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --chown=node:node app ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))"
CMD ["node", "website/server.js"]
