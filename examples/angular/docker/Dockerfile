FROM node:26.15.1-alpine3.24@sha256:dd6f241b9c59c6b93629e3b597f4581a834bce342b9834a68cd6cb264abe113f AS build
WORKDIR /app
ENV NG_CLI_ANALYTICS=false
COPY . .
RUN if [ -f redoc.tgz ]; then npm install ./redoc.tgz; fi && npm install && npm run build

FROM nginx:1.30-alpine
COPY --from=build /app/dist/browser /usr/share/nginx/html
