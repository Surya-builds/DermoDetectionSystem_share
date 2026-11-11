"""
routers/assistant.py — Real LLM-powered dermatology education assistant.
Strictly clinical education, never diagnosing or prescribing.

Key Rules:
1. Language strictly driven by UI selector (EN/HI/KN), enforced in prompt.
   Never detect language from user message, username, or greeting "hi".
2. Background scan context: mentioned ONLY if user explicitly asks about their scan.
   Greetings like "hi" receive a friendly 1-2 sentence greeting with no cancer talk.
3. 1-second retry on Gemini errors, graceful fallback to rule-based education with in-chat notice.
4. Short responses (max ~300 tokens, 2-4 sentences), non-blocking AsyncOpenAI.
5. In-memory cache (10-minute TTL) partitioned by language.
"""

import os
import json
import time
import asyncio
import logging
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel
from dotenv import load_dotenv
from openai import AsyncOpenAI

# Reload .env so changes take effect without manual restarts
load_dotenv("backend/.env", override=True)

logger = logging.getLogger("dermo.assistant")
router = APIRouter(prefix="/assistant", tags=["assistant"])

# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------

class ChatMessageModel(BaseModel):
    role: str  # "user" | "assistant" | "system"
    content: str

class ChatRequest(BaseModel):
    messages: List[ChatMessageModel]
    language: Optional[str] = "en"  # "en", "hi", "kn"
    latest_scan: Optional[Dict[str, Any]] = None

class ChatResponse(BaseModel):
    reply: str
    recommend_doctor: bool = False
    language: str = "en"
    cached: bool = False
    fallback: bool = False

# ---------------------------------------------------------------------------
# In-Memory Cache (10-minute TTL, language-partitioned)
# ---------------------------------------------------------------------------

class AssistantCache:
    def __init__(self, ttl_seconds: int = 600):
        self.ttl = ttl_seconds
        self._store: Dict[str, Dict[str, Any]] = {}

    def _make_key(self, query: str, lang: str, scan_sig: str = "") -> str:
        norm_query = query.strip().lower()
        return f"lang:{lang}:q:{norm_query}:scan:{scan_sig}"

    def get(self, query: str, lang: str, scan_sig: str = "") -> Optional[Dict[str, Any]]:
        key = self._make_key(query, lang, scan_sig)
        item = self._store.get(key)
        if not item:
            return None
        if time.time() - item["timestamp"] > self.ttl:
            del self._store[key]
            return None
        return item["data"]

    def set(self, query: str, lang: str, scan_sig: str, data: Dict[str, Any]):
        key = self._make_key(query, lang, scan_sig)
        self._store[key] = {
            "data": data,
            "timestamp": time.time()
        }

cache = AssistantCache(ttl_seconds=600)

# ---------------------------------------------------------------------------
# LLM Configuration
# ---------------------------------------------------------------------------

def get_llm_config():
    load_dotenv("backend/.env", override=True)
    api_key = os.environ.get("LLM_API_KEY", "").strip()
    base_url = os.environ.get("LLM_BASE_URL", "").strip() or None
    # Read LLM_MODEL with gemini-3.1-flash-lite as default
    model = os.environ.get("LLM_MODEL", "gemini-3.1-flash-lite").strip() or "gemini-3.1-flash-lite"

    if not api_key or api_key.startswith("your_") or api_key.lower() == "placeholder":
        return None, None, None

    if not base_url:
        if api_key.startswith("gsk_"):
            base_url = "https://api.groq.com/openai/v1"
            model = os.environ.get("LLM_MODEL", "llama-3.3-70b-versatile").strip()
        elif api_key.startswith("AIza") or api_key.startswith("AQ."):
            base_url = "https://generativelanguage.googleapis.com/v1beta/openai/"
            model = os.environ.get("LLM_MODEL", "gemini-3.1-flash-lite").strip()
        elif api_key.startswith("sk-or-"):
            base_url = "https://openrouter.ai/api/v1"
            model = os.environ.get("LLM_MODEL", "meta-llama/llama-3.3-70b-instruct").strip()
        else:
            base_url = "https://api.openai.com/v1"
            model = os.environ.get("LLM_MODEL", "gpt-4o-mini").strip()

    return api_key, base_url, model

# ---------------------------------------------------------------------------
# Rule-Based Educational Fallback
# ---------------------------------------------------------------------------

def generate_rule_based_reply(query: str, lang: str, latest_scan: Optional[Dict[str, Any]] = None, is_fallback: bool = True) -> str:
    """
    Generates a concise clinical education response when Gemini is rate-limited or offline.
    Never mentions cancer on greetings.
    """
    q_lower = query.lower().strip()
    prefix = ""
    if is_fallback:
        if lang == "hi":
            prefix = "*(सूचना: लाइव एआई सेवा व्यस्त है। ऑफ़लाइन चिकित्सीय मार्गदर्शन प्रदान किया जा रहा है।)*\n\n"
        elif lang == "kn":
            prefix = "*(ಸೂಚನೆ: ಲೈವ್ AI ಸೇವಾ ಮಿತಿ ಮೀರಿದೆ. ಆಫ್‌ಲೈನ್ ವೈದ್ಯಕೀಯ ಮಾರ್ಗದರ್ಶನ ನೀಡಲಾಗುತ್ತಿದೆ.)*\n\n"
        else:
            prefix = "*(Notice: Live AI service limit reached. Providing offline clinical guidance.)*\n\n"

    # 1. Greetings: short, friendly, no cancer mentions
    if q_lower in ("hi", "hello", "hey", "namaste", "namaskar", "namaskara", "hi!", "hello!", "good morning", "good evening"):
        if lang == "hi":
            return prefix + "नमस्ते! मैं आपका त्वचा स्वास्थ्य और शिक्षा सहायक हूँ। आज मैं आपकी त्वचा की देखभाल या प्रश्नों में कैसे सहायता कर सकता हूँ?"
        elif lang == "kn":
            return prefix + "ನಮಸ್ಕಾರ! ನಾನು ನಿಮ್ಮ ಚರ್ಮದ ಆರೋಗ್ಯ ಶಿಕ್ಷಣ ಸಹಾಯಕ. ಇಂದು ನಿಮ್ಮ ಚರ್ಮದ ಆರೋಗ್ಯ ಮತ್ತು ಆರೈಕೆಗೆ ಸಂಬಂಧಿಸಿದಂತೆ ನಾನು ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?"
        else:
            return prefix + "Hello! I am your dermatology education assistant. How can I assist you with your skin health or skin care questions today?"

    # 2. Mole inquiry
    if "mole" in q_lower or "मस्सा" in q_lower or "तिल" in q_lower or "ಮಚ್ಚೆ" in q_lower:
        if lang == "hi":
            return prefix + "तिल त्वचा की कोशिकाओं (मेलानोसाइट्स) के एक स्थान पर इकट्ठा होने से बनते हैं और ज्यादातर हानिरहित होते हैं। यदि किसी तिल का आकार, रंग या किनारा असामान्य रूप से बदल रहा हो, तो त्वचा विशेषज्ञ से जांच अवश्य करवाएं।"
        elif lang == "kn":
            return prefix + "ಮಚ್ಚೆಗಳು ಚರ್ಮದ ಮೆಲನೋಸೈಟ್ ಕೋಶಗಳ ಸಮೂಹದಿಂದ ಉಂಟಾಗುವ ಸಾಮಾನ್ಯ ರಚನೆಗಳಾಗಿದ್ದು, ಹೆಚ್ಚಿನವು ಅಪಾಯಕಾರಿಯಲ್ಲ. ಆದರೆ ಮಚ್ಚೆಯ ಬಣ್ಣ, ಆಕಾರ ಅಥವಾ ಗಾತ್ರದಲ್ಲಿ ಬದಲಾವಣೆ ಕಂಡುಬಂದಲ್ಲಿ ಚರ್ಮರೋಗ ತಜ್ಞರಿಂದ ಪರೀಕ್ಷಿಸುವುದು ಮುಖ್ಯ."
        else:
            return prefix + "A mole is a common skin growth formed by clusters of pigment-producing cells (melanocytes), and most are completely benign. It is important to monitor them using the ABCDE rule and consult a dermatologist if any mole changes in size, border, or color."

    # 3. Explicit scan questions
    is_scan_query = any(k in q_lower for k in ["scan", "result", "report", "my skin photo", "स्कैन", "रिपोर्ट", "ಪರೀಕ್ಷೆ", "ವರದಿ"])
    if is_scan_query and latest_scan:
        flag_score = float(latest_scan.get("flag_score", 0.0)) * 100
        top_class = latest_scan.get("top_class", "Lesion")
        top_code = latest_scan.get("top_class_code", "")
        is_high_risk = flag_score >= 30.0 or top_code in ("mel", "bcc", "akiec") or "review" in str(latest_scan.get("risk_flag", "")).lower()

        if is_high_risk:
            if lang == "hi":
                return prefix + f"आपकी हालिया स्क्रीनिंग में उच्च जोखिम स्कोर ({flag_score:.1f}%) और {top_class} के लक्षण दर्ज किए गए हैं। कृपया इस क्षेत्र को धूप और रगड़ से बचाएं और त्वचा विशेषज्ञ से प्रत्यक्ष जांच कराएं।"
            elif lang == "kn":
                return prefix + f"ನಿಮ್ಮ ಇತ್ತೀಚಿನ ತಪಾಸಣೆಯು ಹೆಚ್ಚಿನ ಅಪಾಯದ ಸ್ಕೋರ್ ({flag_score:.1f}%) ಮತ್ತು {top_class} ಲಕ್ಷಣಗಳನ್ನು ತೋರಿಸುತ್ತದೆ. ತಕ್ಷಣವೇ ಚರ್ಮರೋಗ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಲು ಶಿಫಾರಸು ಮಾಡುತ್ತೇವೆ."
            else:
                return prefix + f"Your recent screening detected an elevated risk score ({flag_score:.1f}%) with {top_class} features. Please protect this area from sun and friction, and consult a dermatologist for a clinical evaluation."
        else:
            if lang == "hi":
                return prefix + f"आपका हालिया स्कैन मुख्य रूप से सौम्य लक्षण ({top_class}) दर्शाता है। मासिक स्व-जांच जारी रखें और दैनिक सनस्क्रीन का उपयोग करें।"
            elif lang == "kn":
                return prefix + f"ನಿಮ್ಮ ಇತ್ತೀಚಿನ ಸ್ಕ್ಯಾನ್ ಸೌಮ್ಯ ಗುಣಲಕ್ಷಣಗಳನ್ನು ({top_class}) ಸೂಚಿಸುತ್ತದೆ. ನಿಯಮಿತ ಸ್ವಯಂ ತಪಾಸಣೆ ಮತ್ತು ಬಿಸಿಲಿನ ರಕ್ಷಣೆ ಮುಂದುವರಿಸಿ."
            else:
                return prefix + f"Your recent screening indicates predominantly benign characteristics ({top_class}). Continue routine monthly skin self-monitoring and maintain daily SPF photoprotection."

    # 4. Red-flag symptoms
    red_flag_terms = ["bleed", "grow", "itch", "pain", "crust", "changing", "color", "spread", "खून", "दर्द", "खुजली", "बदल", "ರಕ್ತ", "ತುರಿಕೆ", "ಬೆಳೆಯುತ್ತಿದೆ"]
    if any(k in q_lower for k in red_flag_terms):
        if lang == "hi":
            return prefix + "कोई भी त्वचा का घाव या तिल जिसमें से खून बहता हो, जो आकार या रंग बदल रहा हो, उसकी तुरंत त्वचा विशेषज्ञ द्वारा व्यक्तिगत जांच जरूरी है। एआई केवल शैक्षिक संदर्भ के लिए है।"
        elif lang == "kn":
            return prefix + "ರಕ್ತಸ್ರಾವವಾಗುವ, ಗಾತ್ರ ಅಥವಾ ಬಣ್ಣ ಬದಲಾಗುವ ಯಾವುದೇ ಚರ್ಮದ ಗಾಯವನ್ನು ಚರ್ಮರೋಗ ತಜ್ಞರಿಂದ ಪರೀಕ್ಷಿಸಬೇಕು. AI ಕೇವಲ ಶೈಕ್ಷಣಿಕ ಮಾಹಿತಿಗಾಗಿ ಮಾತ್ರ."
        else:
            return prefix + "Any skin lesion presenting bleeding, rapid size or color changes, or persistent itching requires prompt in-person dermoscopic evaluation by a dermatologist. AI screening tools are educational and cannot replace a biopsy."

    # 5. General fallback
    if lang == "hi":
        return prefix + "मैं आपका त्वचा शिक्षा सहायक हूँ। मैं स्किन स्क्रीनिंग परिणाम, धूप से सुरक्षा और तिलों की निगरानी के नियमों को समझाने में मदद कर सकता हूँ। किसी भी संदिग्ध घाव के लिए हमेशा त्वचा विशेषज्ञ से संपर्क करें।"
    elif lang == "kn":
        return prefix + "ನಾನು ನಿಮ್ಮ ಚರ್ಮದ ಶಿಕ್ಷಣ ಸಹಾಯಕ. ಸ್ಕ್ಯಾನ್ ಫಲಿತಾಂಶಗಳು, ಬಿಸಿಲಿನ ರಕ್ಷಣೆ ಮತ್ತು ಚರ್ಮದ ಆರೋಗ್ಯದ ಬಗ್ಗೆ ಮಾಹಿತಿ ನೀಡಬಲ್ಲೆ. ಯಾವುದೇ ಸಂದೇಹಾಸ್ಪದ ಗಾಯಗಳಿಗಾಗಿ ಯಾವಾಗಲೂ ಚರ್ಮರೋಗ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಿ."
    else:
        return prefix + "I am your dermatology education assistant. I can help explain skin screening results, photoprotection practices, and the ABCDE rule for monitoring moles. Always consult a dermatologist for medical evaluation."

# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.get("/status")
def get_assistant_status():
    """
    Checks if the assistant LLM is configured and reports active model.
    """
    api_key, _, model = get_llm_config()
    is_available = bool(api_key)
    return {
        "available": is_available,
        "model": model if is_available else None,
        "detail": f"Ready ({model})" if is_available else "Assistant unavailable: LLM_API_KEY is not configured in backend/.env"
    }

@router.post("/chat", response_model=ChatResponse)
async def chat_with_assistant(req: ChatRequest):
    """
    Dermatology education assistant. Real LLM call with:
    - Strict UI language enforcement (EN/HI/KN)
    - Background scan context (used ONLY if explicitly asked)
    - Friendly 1-2 sentence greetings with zero cancer mention
    - Non-blocking async execution (AsyncOpenAI)
    - 10-minute in-memory cache partitioned by language
    - 1-second retry on 429/Gemini errors, with rule-based fallback
    - Strict 2-4 sentence limit (max 300 output tokens)
    - Truncated history (last 6 messages)
    """
    # 1. Strictly sanitize requested language
    raw_lang = (req.language or "en").strip().lower()
    language = raw_lang if raw_lang in ("en", "hi", "kn") else "en"
    
    # Extract latest user message
    user_msgs = [m.content for m in req.messages if m.role == "user"]
    last_user_query = user_msgs[-1] if user_msgs else "Hello"
    q_lower = last_user_query.lower().strip()
    is_greeting = q_lower in ("hi", "hello", "hey", "namaste", "namaskar", "namaskara", "hi!", "hello!")

    # Scan signature for caching
    scan_sig = ""
    if req.latest_scan:
        scan_sig = f"{req.latest_scan.get('top_class_code','')}:{req.latest_scan.get('flag_score', 0):.2f}"

    # 2. Check in-memory cache (10 min TTL, language partitioned)
    cached_data = cache.get(last_user_query, language, scan_sig)
    if cached_data:
        logger.info(f"Serving cached response for lang={language}, query='{last_user_query[:30]}...'")
        return ChatResponse(
            reply=cached_data["reply"],
            recommend_doctor=cached_data["recommend_doctor"],
            language=language,
            cached=True,
            fallback=cached_data.get("fallback", False)
        )

    # 3. Get LLM configuration
    api_key, base_url, model = get_llm_config()
    
    if not api_key:
        fallback_reply = generate_rule_based_reply(last_user_query, language, req.latest_scan, is_fallback=True)
        return ChatResponse(
            reply=fallback_reply,
            recommend_doctor=not is_greeting,
            language=language,
            cached=False,
            fallback=True
        )

    # 4. Enforce language instruction strictly based on UI selector
    if language == "hi":
        lang_instruction = (
            "CRITICAL LANGUAGE ENFORCEMENT:\n"
            "You MUST reply ONLY in natural, fluent Hindi written in Devanagari script (हिन्दी).\n"
            "Do NOT reply in English or Romanized Hindi under any circumstances, even if the user writes in English."
        )
    elif language == "kn":
        lang_instruction = (
            "CRITICAL LANGUAGE ENFORCEMENT:\n"
            "You MUST reply ONLY in natural, fluent Kannada written in Kannada script (ಕನ್ನಡ ಲಿಪಿ).\n"
            "Do NOT reply in English or Romanized Kannada under any circumstances, even if the user writes in English."
        )
    else:  # "en"
        lang_instruction = (
            "CRITICAL LANGUAGE ENFORCEMENT:\n"
            "You MUST reply ONLY in clear, natural English.\n"
            "Do NOT reply in Hindi, Kannada, or any other language, even if the user's greeting is 'hi' (the English greeting for hello) or contains non-English words."
        )

    # 5. Build system prompt
    system_prompt = (
        "You are the official Dermatology Education Assistant for Dermo Detection.\n"
        "STRICT CLINICAL SAFETY & CONVERSATION RULES:\n"
        "1. You are an educational assistant only. You MUST NOT diagnose any medical or dermatological condition, nor claim to provide a definitive diagnosis.\n"
        "2. You MUST NOT give prescriptions, medication recommendations, or drug dosing under any circumstances.\n"
        "3. You MUST ALWAYS urge the user to see a qualified dermatologist for any skin lesion that is changing, bleeding, itching, growing, or showing asymmetric borders or irregular coloration.\n"
        "4. Tone: Empathetic, scientifically grounded, objective, friendly, and reassuring.\n"
        "5. GREETINGS RULE: If the user sends a greeting (e.g. 'hi', 'hello', 'hey', 'namaste', etc.), reply ONLY with a brief, warm, friendly greeting in 1 to 2 sentences asking how you can help with their skin health today. DO NOT mention cancer, tumors, biopsies, or scan results in response to a simple greeting.\n"
        "6. LENGTH: Keep replies concise: 2 to 4 sentences maximum (approx 40-80 words). Never output lengthy paragraphs, bulleted lists, or essays.\n"
        f"7. {lang_instruction}\n"
    )

    # Background scan context: ONLY volunteer if user asks about scan/results
    if req.latest_scan:
        scan = req.latest_scan
        top_class = scan.get("top_class", "Unknown")
        conf = float(scan.get("confidence", 0.0)) * 100
        flag_score = float(scan.get("flag_score", 0.0)) * 100
        risk_flag = scan.get("risk_flag", "Unknown")
        system_prompt += (
            f"\n[BACKGROUND CONTEXT ONLY - DO NOT VOLUNTEER UNLESS ASKED]\n"
            f"The user has a prior scan record on file: {top_class} ({conf:.1f}% confidence, risk flag: {risk_flag}, malignant score: {flag_score:.1f}%).\n"
            f"RULES FOR THIS SCAN CONTEXT:\n"
            f"- DO NOT mention this scan or any cancer/lesion risks unless the user explicitly asks about their scan, previous results, or report.\n"
            f"- If the user asks general questions (e.g. 'what is a mole?', 'how to protect skin'), answer their question directly without bringing up their previous scan.\n"
        )

    # History: send ONLY the last 6 messages
    valid_history = [m for m in req.messages if m.role in ("user", "assistant")][-6:]
    formatted_messages = [{"role": "system", "content": system_prompt}]
    for m in valid_history:
        formatted_messages.append({"role": m.role, "content": m.content})

    # 6. Non-blocking call with 1-second retry on failure, then fallback
    reply = ""
    is_fallback = False
    attempt = 0
    max_attempts = 2

    while attempt < max_attempts:
        attempt += 1
        try:
            client = AsyncOpenAI(api_key=api_key, base_url=base_url, timeout=25.0)
            completion = await client.chat.completions.create(
                model=model,
                messages=formatted_messages,
                temperature=0.3,
                max_tokens=300,
            )
            reply = completion.choices[0].message.content or ""
            reply = reply.strip()
            if reply:
                break
        except Exception as e:
            logger.warning(f"Assistant LLM attempt {attempt}/{max_attempts} failed: {e}")
            if attempt < max_attempts:
                await asyncio.sleep(1.0)
            else:
                logger.error(f"All LLM attempts failed. Falling back to rule-based answer. Reason: {e}")
                reply = generate_rule_based_reply(last_user_query, language, req.latest_scan, is_fallback=True)
                is_fallback = True

    if not reply:
        reply = generate_rule_based_reply(last_user_query, language, req.latest_scan, is_fallback=True)
        is_fallback = True

    # 7. Doctor recommendation heuristic (never recommend on greetings)
    if is_greeting:
        recommend = False
    else:
        lower_reply = reply.lower()
        user_texts = " ".join([m.content.lower() for m in req.messages if m.role == "user"])
        
        red_flag_user = any(k in user_texts for k in [
            "bleed", "changing", "growing", "itch", "crust", "pain",
            "खून", "बदल", "रंग", "दाग", "मस्सा",
            "ರಕ್ತ", "ಬೆಳೆಯುತ್ತಿದೆ", "ಬದಲಾಗುತ್ತಿದೆ", "ತುರಿಕೆ"
        ])
        
        doctor_mentions = any(k in lower_reply for k in [
            "dermatologist", "doctor", "clinic", "physician", "biopsy", "consult", "appointment", "in-person", "see a"
        ]) or any(k in reply for k in [
            "त्वचा विशेषज्ञ", "डॉक्टर", "चिकित्सक", "परामर्श", "जांच", "अस्पताल",
            "ಚರ್ಮರೋಗ", "ವೈದ್ಯ", "ತಜ್ಞ", "ಸಮಾಲೋಚನೆ", "ಪರೀಕ್ಷೆ"
        ])

        high_risk_scan = bool(
            req.latest_scan and any(k in q_lower for k in ["scan", "result", "report"]) and (
                float(req.latest_scan.get("flag_score", 0)) >= 0.25 
                or "review" in str(req.latest_scan.get("risk_flag", "")).lower()
            )
        )

        recommend = red_flag_user or doctor_mentions or high_risk_scan

    response_data = {
        "reply": reply,
        "recommend_doctor": recommend,
        "language": language,
        "fallback": is_fallback
    }

    # 8. Save in 10-minute cache
    cache.set(last_user_query, language, scan_sig, response_data)

    return ChatResponse(
        reply=reply,
        recommend_doctor=recommend,
        language=language,
        cached=False,
        fallback=is_fallback
    )

# Backward compatibility
@router.post("/query")
def consult_assistant_legacy(req: dict):
    guidance = (
        "Based on clinical dermoscopy protocols (ABCD rule and 7-point checklist), "
        "any skin lesion presenting asymmetric borders, diameter > 6mm, or color variegation "
        "requires direct dermoscopic assessment by a qualified dermatologist. "
        "This system does not replace clinical histology."
    )
    return {
        "reply": guidance,
        "disclaimer": "Assistive AI decision-support only. Not a medical diagnosis.",
    }
