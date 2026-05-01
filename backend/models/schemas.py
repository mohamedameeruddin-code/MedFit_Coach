from pydantic import BaseModel
from typing import List, Optional
from datetime import datetime

# User Schemas
class UserBase(BaseModel):
    name: str
    email: str

class UserCreate(UserBase):
    pass

class User(UserBase):
    id: int
    class Config:
        orm_mode = True

# Workout Schemas
class AssignedWorkoutBase(BaseModel):
    exercise_name: str
    reps: int
    sets: int
    scheduled_date: str

class AssignedWorkoutCreate(AssignedWorkoutBase):
    user_id: int

class AssignedWorkout(AssignedWorkoutBase):
    id: int
    user_id: int
    class Config:
        orm_mode = True

class WorkoutAssignmentRequest(BaseModel):
    user_id: int
    exercises: List[AssignedWorkoutBase]

class WorkoutLogBase(BaseModel):
    user_id: int
    exercise_name: str
    reps_completed: int
    accuracy_score: float
    duration: int

class WorkoutLogCreate(WorkoutLogBase):
    pass

class WorkoutLog(WorkoutLogBase):
    id: int
    completed_at: datetime
    class Config:
        orm_mode = True
