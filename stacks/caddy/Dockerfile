# Caddy con il modulo DNS di DuckDNS (serve per i certificati con la verifica DNS-01)
FROM caddy:2-builder AS builder
RUN xcaddy build --with github.com/caddy-dns/duckdns

FROM caddy:2
COPY --from=builder /usr/bin/caddy /usr/bin/caddy
