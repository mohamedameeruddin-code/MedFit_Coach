// app.js

const videoElement = document.getElementById('videoElement');
const canvasElement = document.getElementById('canvasElement');
const canvasCtx = canvasElement ? canvasElement.getContext('2d') : null;

// UI Elements
const repCountElement = document.getElementById('repCount');
const feedbackElement = document.getElementById('feedback');
const startBtn = document.getElementById('startBtn');
const logBtn = document.getElementById('logBtn');

let stage = 'up';
let count = 0;
let isExercising = false;

// Helpers
function calculateAngle(a, b, c) {
  const radians = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
  let angle = Math.abs((radians * 180.0) / Math.PI);
  
  if (angle > 180.0) {
    angle = 360 - angle;
  }
  
  return angle;
}

// Backend Integration
window.fetchTodayWorkout = async function(userId) {
  try {
    const response = await fetch(`/api/workout/today/${userId}`);
    const data = await response.json();
    console.log('Today workout:', data);
    return data.Exercises || [];
  } catch (error) {
    console.error('Error fetching workout:', error);
    return [];
  }
}

window.logWorkoutData = async function(userId, exerciseName, repsCompleted, accuracyScore, duration) {
  try {
    const response = await fetch('/api/workout/log', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        userId,
        exerciseName,
        repsCompleted,
        accuracyScore,
        duration
      })
    });
    const data = await response.json();
    if (response.ok) {
      console.log('Workout logged:', data);
      alert('Workout Logged Successfully!');
      window.location.href = 'workout_summary.html';
    } else {
      console.error('Backend error:', data);
      alert('Failed to log workout: ' + (data.error || 'Unknown error'));
      window.location.href = 'workout_summary.html'; // Still navigate so they don't get stuck
    }
  } catch (error) {
    console.error('Error logging workout:', error);
  }
}

// MediaPipe Pose initialization
const pose = new window.Pose({
  locateFile: (file) => {
    return `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`;
  }
});

pose.setOptions({
  modelComplexity: 1,
  smoothLandmarks: true,
  enableSegmentation: false,
  smoothSegmentation: false,
  minDetectionConfidence: 0.5,
  minTrackingConfidence: 0.5
});

pose.onResults((results) => {
  if (!canvasCtx || !results.image) return;
  
  // MATCH CANVAS RESOLUTION TO FEED
  if (canvasElement.width !== results.image.width) {
      canvasElement.width = results.image.width;
      canvasElement.height = results.image.height;
  }

  canvasCtx.save();
  canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
  
  // 1. Draw video frame
  canvasCtx.drawImage(results.image, 0, 0, canvasElement.width, canvasElement.height);
  
  if (results.poseLandmarks) {
    const landmarks = results.poseLandmarks;
    
    // 2. DYNAMIC SKELETAL OVERLAY (Clinical Posture Analysis)
    // Draw connections (skeleton lines)
    window.drawConnectors(canvasCtx, landmarks, window.POSE_CONNECTIONS, {
        color: '#4fdbc8', 
        lineWidth: 4
    });
    // Draw joint markings
    window.drawLandmarks(canvasCtx, landmarks, {
        color: '#ffffff', 
        fillColor: '#006b5f', 
        lineWidth: 2, 
        radius: 4
    });

    if (isExercising) {
      // Determine current exercise from UI text
      const exerciseTitle = document.querySelector('.text-white.font-h2.text-h2')?.innerText || "Squat";
      
      // Clinical Scanning: Check if critical joints are visible
      const criticalJoints = exerciseTitle.includes("Squat") ? [23, 24, 25, 26, 27, 28] : [11, 12, 13, 14, 15, 16];
      const allVisible = criticalJoints.every(idx => landmarks[idx] && landmarks[idx].visibility > 0.6);
      
      const feedbackElement = document.getElementById('feedbackText');

      if (!allVisible) {
        if (feedbackElement) {
          feedbackElement.innerText = "Scanning... Step back to show your full body.";
          feedbackElement.parentElement.classList.add('bg-amber-500/90');
          feedbackElement.parentElement.classList.remove('bg-secondary/90');
        }
        canvasCtx.restore();
        return;
      } else {
        if (feedbackElement) {
          feedbackElement.parentElement.classList.remove('bg-amber-500/90');
          feedbackElement.parentElement.classList.add('bg-secondary/90');
        }
      }

      if (exerciseTitle.includes("Squat")) {
        const hip = landmarks[23];
        const knee = landmarks[25];
        const ankle = landmarks[27];
        
        // Alignment Check (Scanning)
        const shoulder = landmarks[11];
        const backAngle = calculateAngle(shoulder, hip, knee);
        
        if (backAngle < 150) {
          if (feedbackElement) feedbackElement.innerText = "Warning: Keep your back straight!";
        } else {
          const angle = calculateAngle(hip, knee, ankle);
          if (angle < 90) stage = 'down';
          if (angle > 160 && stage === 'down') {
            stage = 'up';
            count++;
            if (repCountElement) repCountElement.innerText = count;

            // MedFit Fatigue Tracking: Record the rep quality
            if (typeof FatigueDetector !== 'undefined') {
              FatigueDetector.recordRep(angle);
            }
          }
          if (feedbackElement) feedbackElement.innerText = stage === 'down' ? "Good depth!" : "Up! Rep completed.";
        }
      } else if (exerciseTitle.includes("Overhead")) {
        const shoulder = landmarks[11];
        const elbow = landmarks[13];
        const wrist = landmarks[15];
        const hip = landmarks[23];
        
        // Alignment Check
        const shoulderLine = Math.abs(landmarks[11].y - landmarks[12].y);
        if (shoulderLine > 0.05) {
          if (feedbackElement) feedbackElement.innerText = "Scanning... Level your shoulders.";
          canvasCtx.restore();
          return;
        }

        const angle = calculateAngle(shoulder, elbow, wrist);
        const shoulderAngle = calculateAngle(hip, shoulder, elbow);

        if (angle < 90) stage = 'down';
        if (angle > 160 && shoulderAngle > 150 && stage === 'down') {
          stage = 'up';
          count++;
          if (repCountElement) repCountElement.innerText = count;
          
          // MedFit Fatigue Tracking: Record the rep quality
          if (typeof FatigueDetector !== 'undefined') {
            FatigueDetector.recordRep(angle);
          }
        }
        if (feedbackElement) feedbackElement.innerText = stage === 'down' ? "Lower weights." : "Full extension!";
      }

      // Process frame for continuous fatigue analysis
      if (typeof FatigueDetector !== 'undefined') {
        const exerciseKey = exerciseTitle.toLowerCase().includes('squat') ? 'squat' : 'overhead_press';
        const JOINT_MAP = {
          squat: ['left_hip', 'left_knee', 'left_ankle'],
          overhead_press: ['left_shoulder', 'left_elbow', 'left_wrist']
        };
        // Note: FrameRepDetector in fatigue_detection.js also tracks reps, 
        // but we keep the current app.js logic for counting and use FatigueDetector for analysis.
      }
    }
  }
  canvasCtx.restore();
});

// Camera
let camera = null;
if (videoElement) {
  camera = new window.Camera(videoElement, {
    onFrame: async () => {
      await pose.send({image: videoElement});
    },
    width: 640,
    height: 480
  });
}

// Event Listeners
if (startBtn) {
  startBtn.addEventListener('click', () => {
    isExercising = !isExercising;
    if (isExercising) {
      camera.start();
      startBtn.innerText = "Stop Exercise";
    } else {
      camera.stop();
      startBtn.innerText = "Start Exercise";
    }
  });
} else if (camera) {
  // Auto-start for Stitch UI
  isExercising = true;
  camera.start();
}

if (logBtn) {
  logBtn.addEventListener('click', () => {
    // Hardcoded userId for demo
    logWorkoutData(1, 'Squat', count, 90.0, 300);
  });
}

// Ensure elements exist
document.addEventListener('DOMContentLoaded', () => {
  console.log("App ready. Connect Stitch UI components by adding proper IDs to elements.");
  
  // Initialize Fatigue Detector
  if (typeof FatigueDetector !== 'undefined') {
    const exerciseTitle = document.querySelector('.text-white.font-h2.text-h2')?.innerText || "Squat";
    const exerciseKey = exerciseTitle.toLowerCase().includes('squat') ? 'squat' : 'overhead_press';
    FatigueDetector.init(exerciseKey);
  }
});
