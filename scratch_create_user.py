import requests
import json

url = "http://127.0.0.1:8000/users/"
data = {"name": "Demo User", "email": "demo@medfit.ai"}
response = requests.post(url, json=data)
print(response.json())
