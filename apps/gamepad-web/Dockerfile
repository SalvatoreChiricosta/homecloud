# syntax=docker/dockerfile:1

# --- Build: SDK completo, solo in questa fase ---
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

# Prima solo il progetto: il restore resta in cache finché le dipendenze non cambiano
COPY GamepadWeb.csproj .
RUN dotnet restore

COPY . .
RUN dotnet publish -c Release -o /app --no-restore

# --- Runtime: immagine chiseled (niente shell né package manager, utente non root) ---
FROM mcr.microsoft.com/dotnet/aspnet:10.0-noble-chiseled
WORKDIR /app
COPY --from=build /app .

EXPOSE 8080/tcp 26760/udp
ENTRYPOINT ["dotnet", "GamepadWeb.dll"]
