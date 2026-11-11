import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { 
  chatWithAssistant, 
  checkAssistantStatus, 
  fetchUserScans, 
  type PredictResponse,
  type AssistantChatMessage,
  type AssistantStatusResponse
} from '../../lib/api';
import { 
  Bot, 
  Send, 
  Mic, 
  MicOff, 
  Volume2, 
  VolumeX, 
  User as UserIcon, 
  AlertTriangle,
  Globe,
  AlertCircle,
  FileCheck2
} from 'lucide-react';

interface ChatMessage {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  timestamp: string;
  recommendDoctor?: boolean;
  isError?: boolean;
}

// Get best available natural voice for the given language
const getBestVoice = (lang: string): SpeechSynthesisVoice | null => {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const langMap: Record<string, string[]> = {
    en: ['en-US', 'en-GB', 'en-IN'],
    hi: ['hi-IN', 'hi'],
    kn: ['kn-IN', 'kn', 'hi-IN']
  };

  const preferred = langMap[lang] || ['en-US'];
  const naturalKeywords = ['Google', 'Samantha', 'Alex', 'Natural', 'Microsoft', 'Veena', 'Lekha', 'Kalpana'];

  for (const bcp of preferred) {
    const matched = voices.filter(v => v.lang.toLowerCase().replace('_', '-').startsWith(bcp.toLowerCase()));
    for (const keyword of naturalKeywords) {
      const premium = matched.find(v => v.name.includes(keyword));
      if (premium) return premium;
    }
    if (matched.length) return matched[0];
  }

  // Fallback to any voice matching language prefix
  const targetPrefix = lang === 'hi' ? 'hi' : lang === 'kn' ? 'kn' : 'en';
  const prefixMatch = voices.find(v => v.lang.toLowerCase().startsWith(targetPrefix));
  return prefixMatch || voices[0];
};

const speakWithNaturalVoice = (text: string, lang: string, onStart?: () => void, onEnd?: () => void) => {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();

  // Clean markdown syntax (*, #, _, `, etc.) from spoken text
  const cleanText = text.replace(/[*#_`~[\]]/g, '').trim();
  if (!cleanText) return;

  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.rate  = 0.92;
  utterance.pitch = 1.0;
  utterance.volume = 1.0;

  const setVoiceAndSpeak = () => {
    const voice = getBestVoice(lang);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = lang === 'hi' ? 'hi-IN' : lang === 'kn' ? 'kn-IN' : 'en-US';
    }
    if (onStart) utterance.onstart = onStart;
    if (onEnd)   utterance.onend   = onEnd;
    utterance.onerror = () => onEnd?.();
    window.speechSynthesis.speak(utterance);
  };

  if (window.speechSynthesis.getVoices().length) {
    setVoiceAndSpeak();
  } else {
    window.speechSynthesis.addEventListener('voiceschanged', setVoiceAndSpeak, { once: true });
  }
};

export const AiAssistant: React.FC<{ onNavigate?: (path: string) => void }> = ({ onNavigate: _onNavigate }) => {
  const { user, patientProfile } = useAuth();
  const displayName = user?.full_name || patientProfile?.full_name || 'there';
  
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'm0',
      sender: 'ai',
      text: `Hello ${displayName}! I am your AI Skin Health Assistant. You can ask me about skin care, your scan results, appointment booking, or lifestyle tips. You can also speak to me using the microphone.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
  ]);

  const [inputText, setInputText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isTtsEnabled, setIsTtsEnabled] = useState(true);
  const [selectedLanguage, setSelectedLanguage] = useState<'en' | 'hi' | 'kn'>('en');
  const [isTyping, setIsTyping] = useState(false);

  // Status & Latest Scan Context
  const [assistantStatus, setAssistantStatus] = useState<AssistantStatusResponse | null>(null);
  const [latestScan, setLatestScan] = useState<PredictResponse | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  // Load Assistant health/availability and user's latest real scan
  useEffect(() => {
    checkAssistantStatus()
      .then(status => setAssistantStatus(status))
      .catch(() => setAssistantStatus({ available: false, detail: 'Assistant unavailable' }));

    if (user?.id) {
      fetchUserScans(user.id)
        .then(scans => {
          if (scans && scans.length > 0) {
            setLatestScan(scans[0]);
          }
        })
        .catch(() => {});
    }
  }, [user?.id]);

  // Setup Web Speech Recognition
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setInputText(transcript);
      setIsListening(false);
    };

    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);

    recognitionRef.current = recognition;
  }, []);

  // When user switches language from button bar (EN / HI / KN), announce change in that native language
  const handleLanguageChange = (lang: 'en' | 'hi' | 'kn') => {
    setSelectedLanguage(lang);

    let greeting = '';
    if (lang === 'hi') {
      greeting = 'भाषा हिंदी में सेट की गई है। मैं आपकी त्वचा स्वास्थ्य देखभाल में सहायता के लिए तैयार हूं।';
    } else if (lang === 'kn') {
      greeting = 'ಭಾಷೆಯನ್ನು ಕನ್ನಡಕ್ಕೆ ಹೊಂದಿಸಲಾಗಿದೆ. ನಿಮ್ಮ ಚರ್ಮದ ಆರೋಗ್ಯ ರಕ್ಷಣೆಗೆ ಸಹಾಯ ಮಾಡಲು ನಾನು ಸಿದ್ಧನಾಗಿದ್ದೇನೆ.';
    } else {
      greeting = 'Language set to English. I am ready to assist with your skin health questions.';
    }

    const sysMsg: ChatMessage = {
      id: 'lang_' + Date.now(),
      sender: 'ai',
      text: greeting,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages(prev => [...prev, sysMsg]);

    if (isTtsEnabled) {
      speakWithNaturalVoice(
        greeting,
        lang,
        () => setIsSpeaking(true),
        () => setIsSpeaking(false)
      );
    }
  };

  const toggleListening = () => {
    if (!recognitionRef.current) {
      alert('Speech recognition is not supported in this browser. Please use Google Chrome or a Chromium browser.');
      return;
    }
    if (isListening) {
      recognitionRef.current.stop();
      setIsListening(false);
    } else {
      recognitionRef.current.lang = selectedLanguage === 'hi' ? 'hi-IN' : selectedLanguage === 'kn' ? 'kn-IN' : 'en-US';
      recognitionRef.current.start();
      setIsListening(true);
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || isTyping) return;

    const userMsg: ChatMessage = {
      id: 'u_' + Date.now(),
      sender: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    setInputText('');
    setIsTyping(true);

    // Format the last 10 messages for conversation history
    const historyPayload: AssistantChatMessage[] = updatedMessages
      .slice(-10)
      .map(m => ({
        role: m.sender === 'user' ? 'user' : 'assistant',
        content: m.text
      }));

    // Attach latest real scan context if available
    const scanContext = latestScan ? {
      top_class: latestScan.top_class,
      confidence: latestScan.confidence,
      risk_flag: latestScan.risk_flag,
      flag_score: latestScan.flag_score,
      probabilities: latestScan.probabilities
    } : null;

    try {
      const res = await chatWithAssistant({
        messages: historyPayload,
        language: selectedLanguage,
        latest_scan: scanContext
      });

      const aiMsg: ChatMessage = {
        id: 'a_' + Date.now(),
        sender: 'ai',
        text: res.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        recommendDoctor: res.recommend_doctor
      };

      setMessages(prev => [...prev, aiMsg]);
      setIsTyping(false);

      if (isTtsEnabled) {
        speakWithNaturalVoice(
          res.reply,
          selectedLanguage,
          () => setIsSpeaking(true),
          () => setIsSpeaking(false)
        );
      }
    } catch (err: any) {
      setIsTyping(false);
      const isUnavailable = err?.message?.toLowerCase().includes('unavailable') || err?.message?.toLowerCase().includes('llm_api_key');
      
      const errorMsg: ChatMessage = {
        id: 'err_' + Date.now(),
        sender: 'ai',
        text: isUnavailable
          ? (selectedLanguage === 'hi' 
              ? 'सहायक अनुपलब्ध है: कृपया backend/.env में LLM_API_KEY कॉन्फ़िगर करें।'
              : selectedLanguage === 'kn'
              ? 'ಸಹಾಯಕ ಲಭ್ಯವಿಲ್ಲ: ದಯವಿಟ್ಟು backend/.env ನಲ್ಲಿ LLM_API_KEY ಅನ್ನು ಕಾನ್ಫಿಗರ್ ಮಾಡಿ.'
              : 'Assistant unavailable: Please configure LLM_API_KEY in backend/.env to enable live AI responses.')
          : `Error: ${err?.message || 'Assistant encountered an error.'}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        isError: true
      };

      setMessages(prev => [...prev, errorMsg]);
      if (isUnavailable) {
        setAssistantStatus({ available: false, detail: 'Assistant unavailable: LLM_API_KEY missing' });
      }
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-6 px-4 space-y-4">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[11px] font-mono text-zinc-500 uppercase tracking-wider block">Context-Aware AI</span>
            {latestScan && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <FileCheck2 className="w-3 h-3" />
                Latest Scan: {latestScan.top_class} ({(latestScan.confidence * 100).toFixed(0)}%)
              </span>
            )}
          </div>
          <h1 className="text-2xl font-bold text-zinc-100 flex items-center gap-2">
            AI Skin Health Assistant
            {assistantStatus?.available ? (
              <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-blue-500/10 border border-blue-500/30 text-blue-400 font-normal">
                {assistantStatus.model || 'LLM Live'}
              </span>
            ) : assistantStatus !== null && (
              <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-400 font-normal">
                Assistant unavailable
              </span>
            )}
          </h1>
          <p className="text-xs text-zinc-400">Ask skin care questions, get screening guidance, or speak using your microphone.</p>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-2">
          {/* Language Selector Buttons */}
          <div className="flex items-center gap-0.5 bg-zinc-900 border border-zinc-800 p-1 rounded-xl text-xs">
            <Globe className="w-3.5 h-3.5 text-zinc-400 ml-1 mr-0.5" />
            {(['en', 'hi', 'kn'] as const).map(lang => (
              <button
                key={lang}
                onClick={() => handleLanguageChange(lang)}
                className={`px-2.5 py-1 rounded-lg font-mono font-semibold uppercase transition ${
                  selectedLanguage === lang ? 'bg-blue-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {lang}
              </button>
            ))}
          </div>

          {/* TTS Toggle */}
          <button
            onClick={() => {
              setIsTtsEnabled(!isTtsEnabled);
              if (isTtsEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                window.speechSynthesis.cancel();
              }
            }}
            className={`p-2 rounded-xl border transition ${
              isTtsEnabled ? 'bg-blue-500/10 border-blue-500/30 text-blue-400' : 'bg-zinc-900 border-zinc-800 text-zinc-500'
            }`}
            title="Toggle Voice Output"
          >
            {isTtsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Assistant Unavailable Banner */}
      {assistantStatus && !assistantStatus.available && (
        <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl flex items-center justify-between text-xs text-amber-400">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              <strong>Assistant unavailable:</strong> LLM_API_KEY is not configured in <code className="font-mono bg-amber-950/40 px-1 py-0.5 rounded text-amber-300">backend/.env</code>.
            </span>
          </div>
          <span className="text-[11px] font-mono text-amber-400/80">Offline</span>
        </div>
      )}

      {/* Chat Window */}
      <div className="glass-panel rounded-2xl border border-zinc-800/80 flex flex-col h-[520px] overflow-hidden">
        
        {/* Speaking Indicator Bar */}
        {isSpeaking && (
          <div className="flex items-center gap-2 px-4 py-2 bg-blue-500/10 border-b border-blue-500/20">
            <div className="flex items-end gap-0.5 h-4">
              {[1,2,3,4,5].map(i => (
                <div
                  key={i}
                  className="w-0.5 bg-blue-400 rounded-full animate-pulse"
                  style={{ height: `${[60,90,70,100,55][i-1]}%`, animationDelay: `${i * 0.1}s` }}
                />
              ))}
            </div>
            <span className="text-xs text-blue-400 font-medium">
              {selectedLanguage === 'hi' ? 'एआई बोल रहा है...' : selectedLanguage === 'kn' ? 'ಎಐ ಮಾತನಾಡುತ್ತಿದೆ...' : 'AI is speaking...'}
            </span>
          </div>
        )}

        {/* Messages Area */}
        <div className="flex-1 p-5 overflow-y-auto space-y-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex items-start gap-3 ${msg.sender === 'user' ? 'flex-row-reverse' : ''}`}
            >
              {/* Avatar */}
              <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
                msg.sender === 'user'
                  ? 'bg-blue-600 border-blue-500 text-white'
                  : msg.isError
                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-400'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-300'
              }`}>
                {msg.sender === 'user' ? (
                  <UserIcon className="w-3.5 h-3.5" />
                ) : msg.isError ? (
                  <AlertTriangle className="w-3.5 h-3.5" />
                ) : (
                  <Bot className="w-3.5 h-3.5" />
                )}
              </div>

              <div className="max-w-[82%] space-y-2">
                <div className={`px-4 py-3 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap ${
                  msg.sender === 'user'
                    ? 'bg-blue-600 text-white rounded-tr-sm'
                    : msg.isError
                    ? 'bg-amber-950/20 text-amber-300 border border-amber-500/30 rounded-tl-sm'
                    : 'bg-zinc-900/80 text-zinc-200 border border-zinc-800/80 rounded-tl-sm'
                }`}>
                  {msg.text}
                </div>

                <span className={`block text-[10px] text-zinc-600 font-mono ${msg.sender === 'user' ? 'text-right' : ''}`}>
                  {msg.timestamp}
                </span>
              </div>
            </div>
          ))}

          {/* Typing Indicator */}
          {isTyping && (
            <div className="flex items-start gap-3">
              <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 bg-zinc-900 border border-zinc-800 text-zinc-400">
                <Bot className="w-3.5 h-3.5" />
              </div>
              <div className="px-4 py-3 rounded-2xl bg-zinc-900/80 border border-zinc-800 rounded-tl-sm">
                <div className="flex items-end gap-1 h-4">
                  {[0, 1, 2].map(i => (
                    <div
                      key={i}
                      className="w-1.5 h-1.5 rounded-full bg-zinc-400 animate-bounce"
                      style={{ animationDelay: `${i * 0.15}s` }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar */}
        <form
          onSubmit={handleSendMessage}
          className="p-4 bg-zinc-950/60 border-t border-zinc-800/80 flex items-center gap-2.5"
        >
          {/* Microphone */}
          <button
            type="button"
            onClick={toggleListening}
            className={`p-2.5 rounded-xl border transition flex items-center justify-center shrink-0 ${
              isListening
                ? 'bg-red-500 border-red-400 text-white animate-pulse'
                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
            title={isListening ? 'Stop listening' : 'Speak via microphone'}
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          {/* Text Input */}
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={isTyping}
            placeholder={
              isListening 
                ? (selectedLanguage === 'hi' ? 'सुन रहा है...' : selectedLanguage === 'kn' ? 'ಆಲಿಸಲಾಗುತ್ತಿದೆ...' : 'Listening...')
                : assistantStatus && !assistantStatus.available
                ? 'Assistant unavailable (configure LLM_API_KEY in backend/.env)'
                : (selectedLanguage === 'hi' ? 'त्वचा या स्वास्थ्य संबंधी प्रश्न पूछें...' : selectedLanguage === 'kn' ? 'ಚರ್ಮದ ಆರೋಗ್ಯದ ಕುರಿತು ಕೇಳಿ...' : 'Ask about your skin, scans, or lifestyle...')
            }
            className="flex-1 bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs rounded-xl px-4 py-2.5 focus:outline-none focus:border-blue-500 transition disabled:opacity-50"
          />

          {/* Send */}
          <button
            type="submit"
            disabled={!inputText.trim() || isTyping}
            className="p-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-30 text-white rounded-xl transition shadow-sm"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

      </div>

      {/* Required small grey line at bottom */}
      <div className="text-center pt-1 pb-4">
        <p className="text-xs text-zinc-500">
          General skin health information, not medical advice.
        </p>
      </div>

    </div>
  );
};
