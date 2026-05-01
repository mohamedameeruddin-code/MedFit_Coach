from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.database.database import engine, Base
from backend.routes import users, workout

# Create tables
Base.metadata.create_all(bind=engine)

app = FastAPI(title="MedFit AI Fitness Coach API")

# Setup CORS for Stitch frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # Allow all origins for dev
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(users.router)
app.include_router(workout.router)

@app.get("/")
def root():
    return {"message": "Welcome to MedFit API"}
