from fastapi import APIRouter, Depends, HTTPException, WebSocket
from sqlalchemy.orm import Session
from typing import List
import json

from backend.database.database import get_db
from backend.models import database_models as models
from backend.models import schemas
from backend.services.rep_counter import RepCounter

router = APIRouter(prefix="/workout", tags=["Workouts"])

@router.get("/today/{user_id}", response_model=List[schemas.AssignedWorkout])
def get_today_workout(user_id: int, db: Session = Depends(get_db)):
    # In a real app, filter by today's date
    workouts = db.query(models.AssignedWorkout).filter(models.AssignedWorkout.user_id == user_id).all()
    return workouts

@router.post("/assign")
def assign_workout(request: schemas.WorkoutAssignmentRequest, db: Session = Depends(get_db)):
    db_workouts = []
    for ex in request.exercises:
        db_workout = models.AssignedWorkout(
            user_id=request.user_id,
            exercise_name=ex.exercise_name,
            reps=ex.reps,
            sets=ex.sets,
            scheduled_date=ex.scheduled_date
        )
        db.add(db_workout)
        db_workouts.append(db_workout)
    
    db.commit()
    return {"message": "Workout assigned successfully", "count": len(db_workouts)}

@router.post("/log", response_model=schemas.WorkoutLog)
def log_workout(log: schemas.WorkoutLogCreate, db: Session = Depends(get_db)):
    db_log = models.WorkoutLog(
        user_id=log.user_id,
        exercise_name=log.exercise_name,
        reps_completed=log.reps_completed,
        accuracy_score=log.accuracy_score,
        duration=log.duration
    )
    db.add(db_log)
    db.commit()
    db.refresh(db_log)
    return db_log

# Optional WebSocket for real-time processing
@router.websocket("/ws/process_frame/{exercise_type}")
async def process_frame(websocket: WebSocket, exercise_type: str):
    await websocket.accept()
    counter = RepCounter(exercise_type=exercise_type)
    try:
        while True:
            # Expecting JSON with landmarks
            data = await websocket.receive_text()
            data_json = json.loads(data)
            
            if "landmarks" in data_json:
                # Need to convert dictionary to object-like structure for RepCounter
                class DummyLandmark:
                    def __init__(self, x, y):
                        self.x = x
                        self.y = y
                
                landmarks = {}
                for k, v in data_json["landmarks"].items():
                    landmarks[k] = DummyLandmark(v['x'], v['y'])

                result = counter.process_frame(landmarks)
                await websocket.send_json(result)
    except Exception as e:
        print(f"WebSocket Error: {e}")
