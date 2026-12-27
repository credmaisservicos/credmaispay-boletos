FROM golang:1.27.5-bookworm AS build

# Build: docker build -f backend/Dockerfile -t credmais-go-backend:dev backend
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/credmais-backend ./cmd/api

FROM gcr.io/distroless/static-debian12:nonroot

ENV LISTEN_ADDR=:8080
EXPOSE 8080
COPY --from=build /out/credmais-backend /app/credmais-backend
ENTRYPOINT ["/app/credmais-backend"]
