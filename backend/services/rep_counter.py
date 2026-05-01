from backend.services.pose_detection import calculate_angle

class RepCounter:
    def __init__(self, exercise_type="squat"):
        self.exercise_type = exercise_type
        self.counter = 0
        self.stage = None
        self.feedback = ""

    def process_frame(self, landmarks):
        """
        Process pose landmarks to count reps and provide feedback.
        landmarks: Dictionary of landmark coordinates (x, y, visibility)
        """
        if self.exercise_type == "squat":
            return self._process_squat(landmarks)
        elif self.exercise_type == "pushup":
            return self._process_pushup(landmarks)
        elif self.exercise_type == "overhead_press":
            return self._process_overhead_press(landmarks)
        else:
            return {"counter": self.counter, "stage": self.stage, "feedback": "Unknown exercise", "status": "error"}

    def _process_squat(self, landmarks):
        try:
            # Body Scanning / Alignment Check
            l_shoulder = [landmarks['LEFT_SHOULDER'].x, landmarks['LEFT_SHOULDER'].y]
            r_shoulder = [landmarks['RIGHT_SHOULDER'].x, landmarks['RIGHT_SHOULDER'].y]
            l_hip = [landmarks['LEFT_HIP'].x, landmarks['LEFT_HIP'].y]
            r_hip = [landmarks['RIGHT_HIP'].x, landmarks['RIGHT_HIP'].y]
            l_knee = [landmarks['LEFT_KNEE'].x, landmarks['LEFT_KNEE'].y]
            l_ankle = [landmarks['LEFT_ANKLE'].x, landmarks['LEFT_ANKLE'].y]

            # Check if shoulders and hips are roughly level (scanning for straight posture)
            shoulder_tilt = abs(l_shoulder[1] - r_shoulder[1])
            hip_tilt = abs(l_hip[1] - r_hip[1])
            
            if shoulder_tilt > 0.1 or hip_tilt > 0.1:
                return {"counter": self.counter, "stage": self.stage, "feedback": "Align your body! Shoulders or hips are tilted.", "status": "scanning"}

            angle = calculate_angle(l_hip, l_knee, l_ankle)
            
            if angle > 160:
                if self.stage == "down":
                    self.counter += 1
                    self.feedback = "Good rep!"
                self.stage = "up"
            if angle < 90:
                self.stage = "down"
                self.feedback = "Go deeper if you can!"
            elif angle >= 90 and angle <= 160 and self.stage == "down":
                 self.feedback = "Maintain depth and push up."

            return {"counter": self.counter, "stage": self.stage, "feedback": self.feedback, "angle": angle, "status": "active"}
        except KeyError:
            return {"counter": self.counter, "stage": self.stage, "feedback": "Body not fully visible. Scanning...", "status": "scanning"}

    def _process_overhead_press(self, landmarks):
        try:
            l_shoulder = [landmarks['LEFT_SHOULDER'].x, landmarks['LEFT_SHOULDER'].y]
            l_elbow = [landmarks['LEFT_ELBOW'].x, landmarks['LEFT_ELBOW'].y]
            l_wrist = [landmarks['LEFT_WRIST'].x, landmarks['LEFT_WRIST'].y]
            l_hip = [landmarks['LEFT_HIP'].x, landmarks['LEFT_HIP'].y]

            # Scanning for stability: Check hip and shoulder alignment
            r_shoulder = [landmarks['RIGHT_SHOULDER'].x, landmarks['RIGHT_SHOULDER'].y]
            if abs(l_shoulder[1] - r_shoulder[1]) > 0.08:
                return {"counter": self.counter, "stage": self.stage, "feedback": "Level your shoulders!", "status": "scanning"}

            # Angle at the elbow for the press
            angle = calculate_angle(l_shoulder, l_elbow, l_wrist)
            
            # Angle at the shoulder to ensure arms are raised
            shoulder_angle = calculate_angle(l_hip, l_shoulder, l_elbow)

            if angle > 160 and shoulder_angle > 150:
                if self.stage == "down":
                    self.counter += 1
                    self.feedback = "Full extension! Nice."
                self.stage = "up"
            if angle < 90:
                self.stage = "down"
                self.feedback = "Lower to shoulder level."

            return {"counter": self.counter, "stage": self.stage, "feedback": self.feedback, "angle": angle, "status": "active"}
        except KeyError:
            return {"counter": self.counter, "stage": self.stage, "feedback": "Upper body not fully visible.", "status": "scanning"}

    def _process_pushup(self, landmarks):
        try:
            shoulder = [landmarks['LEFT_SHOULDER'].x, landmarks['LEFT_SHOULDER'].y]
            elbow = [landmarks['LEFT_ELBOW'].x, landmarks['LEFT_ELBOW'].y]
            wrist = [landmarks['LEFT_WRIST'].x, landmarks['LEFT_WRIST'].y]
            hip = [landmarks['LEFT_HIP'].x, landmarks['LEFT_HIP'].y]

            # Scanning for flat back (alignment)
            # Angle at the hip should be relatively straight (around 180 degrees)
            # Using shoulder-hip-knee would be better, but we'll use shoulder-hip-knee if visible
            try:
                knee = [landmarks['LEFT_KNEE'].x, landmarks['LEFT_KNEE'].y]
                back_angle = calculate_angle(shoulder, hip, knee)
                if back_angle < 150:
                    return {"counter": self.counter, "stage": self.stage, "feedback": "Keep your back straight!", "status": "scanning"}
            except KeyError:
                pass # Only check back if knee is visible

            angle = calculate_angle(shoulder, elbow, wrist)
            
            # Pushup logic
            if angle > 160:
                if self.stage == "down":
                    self.counter += 1
                    self.feedback = "Great pushup!"
                self.stage = "up"
            if angle < 90:
                self.stage = "down"
                self.feedback = "Push up now."
                
            return {"counter": self.counter, "stage": self.stage, "feedback": self.feedback, "angle": angle, "status": "active"}
        except KeyError:
             return {"counter": self.counter, "stage": self.stage, "feedback": "Joints not fully visible.", "status": "scanning"}
