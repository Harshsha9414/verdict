# syntax=docker/dockerfile:1
# Go proxy image. Holds GEMINI_API_KEY at runtime only; never baked in.
FROM golang:1.25-alpine AS build
WORKDIR /src
COPY go.mod ./
COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/decisions ./cmd/decisions

FROM alpine:3.22
RUN addgroup -S app && adduser -S -G app app
COPY --from=build /out/decisions /usr/local/bin/decisions
USER app
ENV ADDR=:8080
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
ENTRYPOINT ["decisions"]
