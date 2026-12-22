@echo off
echo.
echo  ============================================
echo   Krishi ML Service Starter
echo  ============================================
echo.

REM Prefer the project root venv if it exists
set "PY=python"
if exist "..\venv\Scripts\python.exe" (
    set "PY=..\venv\Scripts\python.exe"
)

REM Check if model exists
if not exist "model\plant_model.h5" (
    echo  [WARNING] model\plant_model.h5 not found! Running in DEMO MODE.
    echo.
)

REM Install dependencies if needed
echo  [1/2] Ensuring Python dependencies are installed...
"%PY%" -m pip install -r requirements.txt -q

echo.
echo  [2/2] Starting FastAPI ML Server on http://localhost:8000
echo.
echo  API Docs: http://localhost:8000/docs
echo  Health:   http://localhost:8000/health
echo.

"%PY%" -m uvicorn main:app --reload --port 8000 --host 0.0.0.0
