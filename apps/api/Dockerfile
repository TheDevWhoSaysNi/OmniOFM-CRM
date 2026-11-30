# OmniOFM CRM API (Go). Single static binary; migrations are embedded and run at boot.
# Build:  docker build -t omniofm-crm-api .
# Run:    docker run -p 4001:4001 --env-file .env omniofm-crm-api
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/crm-api .

FROM alpine:3.20
RUN apk add --no-cache ffmpeg ca-certificates && adduser -D -u 65532 nonroot
WORKDIR /app
COPY --from=build /out/crm-api /app/crm-api
ENV PORT=4001
EXPOSE 4001
USER nonroot
ENTRYPOINT ["/app/crm-api"]
