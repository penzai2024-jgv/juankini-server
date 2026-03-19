# JuanKini Bridge Server

Servidor que conecta el bot de Telegram con la extensión de Chrome de forma bidireccional.

## Deploy en Render.com (gratis, 5 minutos)

### 1. Sube el código a GitHub
- Ve a github.com → New repository → llámalo `juankini-server`
- Sube los archivos: `server.js`, `package.json`, `render.yaml`

### 2. Crea el servicio en Render
- Ve a render.com → New → Web Service
- Conecta tu repo de GitHub (`juankini-server`)
- Render detecta automáticamente el `render.yaml`

### 3. Agrega tu API Key de Anthropic
- En Render → tu servicio → Environment
- Agrega variable: `ANTHROPIC_KEY` = `sk-ant-api03-...`
- (El token de Telegram y Chat ID ya están en render.yaml)

### 4. Despliega y copia la URL
- Clic en "Deploy" → espera ~2 minutos
- Copia la URL: `https://juankini-bot.onrender.com`

### 5. Configura el webhook de Telegram
Abre en tu navegador (reemplaza con tu URL real):
```
https://juankini-bot.onrender.com/setup?url=https://juankini-bot.onrender.com
```
Debe responder: `{"ok":true,"result":true}`

### 6. Configura la extensión de Chrome
- Abre la extensión → ⚙️ Configuración
- Pega tu URL en "URL del servidor bridge"
- Guarda

## Cómo funciona

```
[Chrome Extension] ──POST /context──► [Render Server] ──notifica──► [Telegram Android]
                                              │
[Telegram Android] ──mensaje──► [Webhook] ──► Claude API ──► respuesta ──► Telegram
                                              │
[Chrome Extension] ──GET /poll──────────────►│◄── respuesta aparece en el chat
```

## Endpoints

- `GET /` — health check
- `POST /context` — recibe contexto del navegador (llamado por la extensión)
- `POST /webhook` — webhook de Telegram (mensajes entrantes)
- `GET /poll?since=ID` — la extensión consulta si hay respuestas nuevas
- `GET /setup?url=URL` — configura el webhook de Telegram

## Variables de entorno

| Variable | Valor |
|----------|-------|
| `TELEGRAM_TOKEN` | `8519680179:AAG-...` |
| `CHAT_ID` | `8626566073` |
| `ANTHROPIC_KEY` | tu API key de Anthropic |
| `PORT` | automático en Render |

## Comandos del bot

- `/start` o `/ayuda` — instrucciones
- `/contexto` — ver el último contenido enviado desde el navegador
- `/limpiar` — borrar el contexto guardado
- Cualquier mensaje → Claude responde, iterando sobre el contexto del navegador si existe
