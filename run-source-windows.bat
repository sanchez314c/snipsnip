@echo off
echo === Running snipsnip from source (Windows) ===

if not exist "node_modules" (
    echo [SETUP] Installing dependencies...
    call npm install
)

call npm run dev
