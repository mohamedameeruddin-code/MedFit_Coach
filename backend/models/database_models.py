from sqlalchemy import Column, Integer, String, Float, ForeignKey, DateTime
from sqlalchemy.orm import relationship
from backend.database.database import Base
from datetime import datetime

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, index=True)
    email = Column(String, unique=True, index=True)

    workouts = relationship("AssignedWorkout", back_populates="user")
    logs = relationship("WorkoutLog", back_populates="user")

class AssignedWorkout(Base):
    __tablename__ = "assigned_workouts"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    exercise_name = Column(String)
    reps = Column(Integer)
    sets = Column(Integer)
    scheduled_date = Column(String)

    user = relationship("User", back_populates="workouts")

class WorkoutLog(Base):
    __tablename__ = "workout_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    exercise_name = Column(String)
    reps_completed = Column(Integer)
    accuracy_score = Column(Float)
    duration = Column(Integer) # in seconds
    completed_at = Column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="logs")
