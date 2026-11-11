import os
import sys
import json
import requests
from dotenv import load_dotenv

BASE_URL = "http://localhost:8000"

def test_assistant():
    print("=" * 60)
    print("DERMODETECT AI ASSISTANT ENDPOINT VERIFICATION")
    print("=" * 60)

    # 1. Test Status without key (or current status)
    print("\n[1] Check Assistant Status Endpoint (GET /assistant/status)")
    r = requests.get(f"{BASE_URL}/assistant/status")
    assert r.status_code == 200, f"Status check failed: {r.text}"
    status_data = r.json()
    print(f" -> Status: {status_data}")

    load_dotenv("backend/.env", override=True)
    api_key = os.environ.get("LLM_API_KEY", "").strip()

    if not api_key:
        print("\n[2] Testing Missing LLM_API_KEY Handling (POST /assistant/chat)")
        r = requests.post(
            f"{BASE_URL}/assistant/chat",
            json={
                "messages": [{"role": "user", "content": "Hello, I have a skin query."}],
                "language": "en"
            }
        )
        assert r.status_code == 503, f"Expected 503, got {r.status_code}"
        assert "Assistant unavailable" in r.text
        print(" -> Verified: Server returned HTTP 503 Service Unavailable:")
        print(f"    {r.text}")
        print("\n[!] To test live LLM completions in English, Hindi, and Kannada, please set LLM_API_KEY in backend/.env")
        return

    # If key is present, test all 3 languages with real LLM calls
    print(f"\n[2] LLM_API_KEY detected! Testing live LLM completions...")

    sample_scan = {
        "top_class": "Melanocytic Nevi",
        "top_class_code": "nv",
        "confidence": 0.88,
        "risk_flag": "Likely benign, continue monitoring",
        "flag_score": 0.08,
        "probabilities": {
            "akiec": 0.02,
            "bcc": 0.03,
            "bkl": 0.04,
            "df": 0.01,
            "mel": 0.03,
            "nv": 0.88,
            "vasc": 0.01
        }
    }

    # Test 1: English (with scan context & red flag question)
    print("\n[Test 1: English (EN) with Scan Context]")
    payload_en = {
        "messages": [
            {"role": "user", "content": "What does my latest scan result mean? Also, the mole has started changing color and bleeding slightly."}
        ],
        "language": "en",
        "latest_scan": sample_scan
    }
    r = requests.post(f"{BASE_URL}/assistant/chat", json=payload_en)
    assert r.status_code == 200, f"English chat failed: {r.text}"
    res_en = r.json()
    print(f" -> Recommend Doctor: {res_en.get('recommend_doctor')}")
    print(f" -> Reply:\n{res_en.get('reply')}\n")

    # Test 2: Hindi (HI)
    print("\n[Test 2: Hindi (HI) - Devanagari Script]")
    payload_hi = {
        "messages": [
            {"role": "user", "content": "नमस्ते, क्या त्वचा के मस्सों के लिए धूप से बचना जरूरी है? सनस्क्रीन कैसे लगानी चाहिए?"}
        ],
        "language": "hi",
        "latest_scan": sample_scan
    }
    r = requests.post(f"{BASE_URL}/assistant/chat", json=payload_hi)
    assert r.status_code == 200, f"Hindi chat failed: {r.text}"
    res_hi = r.json()
    print(f" -> Recommend Doctor: {res_hi.get('recommend_doctor')}")
    print(f" -> Reply (Hindi):\n{res_hi.get('reply')}\n")

    # Test 3: Kannada (KN)
    print("\n[Test 3: Kannada (KN) - Kannada Script]")
    payload_kn = {
        "messages": [
            {"role": "user", "content": "ನನ್ನ ಚರ್ಮದ ಮೇಲೆ ಒಂದು ಕಪ್ಪು ಮಚ್ಚೆ ಇದ್ದು ಇತ್ತೀಚೆಗೆ ಬೆಳೆಯುತ್ತಿದೆ ಮತ್ತು ರಕ್ತ ಬರುತ್ತಿದೆ. ನಾನು ಏನು ಮಾಡಬೇಕು?"}
        ],
        "language": "kn",
        "latest_scan": sample_scan
    }
    r = requests.post(f"{BASE_URL}/assistant/chat", json=payload_kn)
    assert r.status_code == 200, f"Kannada chat failed: {r.text}"
    res_kn = r.json()
    print(f" -> Recommend Doctor: {res_kn.get('recommend_doctor')}")
    print(f" -> Reply (Kannada):\n{res_kn.get('reply')}\n")

    print("=" * 60)
    print("ALL 3 LANGUAGE TESTS COMPLETED SUCCESSFULLY!")
    print("=" * 60)

if __name__ == "__main__":
    test_assistant()
