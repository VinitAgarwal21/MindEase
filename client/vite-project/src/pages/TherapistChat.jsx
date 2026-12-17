// src/pages/TherapistChat.jsx
import React, { useEffect, useRef, useState, useCallback } from "react";
import ChatMessage from "../components/ChatMessage";
import { sendTherapyMessage } from "../services/api";
import { useAuth } from "../context/AuthContext.jsx";
import { Mic, MicOff, Volume2, VolumeX, Send } from "lucide-react";

// ── Web Speech API helpers ──────────────────────────────────
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const synth = window.speechSynthesis;

export default function TherapistChat() {
  const { user } = useAuth();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const endRef = useRef(null);

  // Voice state
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true); // auto-speak replies
  const [transcript, setTranscript] = useState("");
  const recognitionRef = useRef(null);
  const transcriptRef = useRef(""); // To store latest transcript for auto-send
  const utteranceRef = useRef(null); // Prevent garbage collection of long AI replies
  const sendMessageRef = useRef(null); // To fix stale closures in speech callbacks

  // Per-user storage key
  const storageKey = user?.id ? `therapistChatHistory_${user.id}` : "therapistChatHistory";

  // ── Load history ──────────────────────────────────────────
  useEffect(() => {
    const stored = localStorage.getItem(storageKey);
    if (stored) {
      try {
        setMessages(JSON.parse(stored));
        return;
      } catch (e) { /* ignore */ }
    }
    setMessages([
      { role: "assistant", content: "Hello — I'm your virtual therapist. How are you feeling today?" },
    ]);
  }, [storageKey]);

  // ── Persist ───────────────────────────────────────────────
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(messages)); }
    catch (_) { }
  }, [messages, storageKey]);

  // ── Auto-scroll ───────────────────────────────────────────
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // ── Speech synthesis (calm voice) ─────────────────────────
  const speak = useCallback((text, force = false) => {
    if (!synth || (!voiceEnabled && !force)) return;
    synth.cancel(); // stop any current speech

    const utterance = new SpeechSynthesisUtterance(text);
    utteranceRef.current = utterance; // Keep reference to prevent garbage collection mid-speech
    
    utterance.rate = 0.85;   // slightly slower for calm effect
    utterance.pitch = 0.95;  // slightly lower pitch
    utterance.volume = 0.9;

    // Pick a calm/soft English voice if available
    const voices = synth.getVoices();
    const preferred = voices.find(
      (v) => v.lang.startsWith("en") && /female|samantha|zira|google.*us/i.test(v.name)
    ) || voices.find(
      (v) => v.lang.startsWith("en")
    );
    if (preferred) utterance.voice = preferred;

    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);

    synth.speak(utterance);
  }, [voiceEnabled]);

  // ── Speech recognition (mic input) ────────────────────────
  const startListening = useCallback(() => {
    if (!SpeechRecognition) {
      alert("Speech recognition is not supported in this browser. Please use Chrome or Edge.");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let interim = "";
      let final = "";
      for (let i = 0; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          final += event.results[i][0].transcript;
        } else {
          interim += event.results[i][0].transcript;
        }
      }
      const currentText = final || interim;
      setTranscript(currentText);
      transcriptRef.current = currentText; // Update tracking ref
    };

    recognition.onend = () => {
      setIsListening(false);
      // Auto-send using the latest transcript
      if (transcriptRef.current && sendMessageRef.current) {
        sendMessageRef.current(transcriptRef.current, true);
        transcriptRef.current = "";
      }
    };

    recognition.onerror = (event) => {
      console.error("Speech recognition error:", event.error);
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    transcriptRef.current = "";
    recognition.start();
    setIsListening(true);
    setTranscript("");
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
  }, []);

  // ── Send message ──────────────────────────────────────────
  const sendMessage = async (text, fromVoice = false) => {
    if (!text) return;
    setLoading(true);
    setTranscript("");

    setMessages((prev) => [...prev, { role: "user", content: text }]);

    const historyForServer = messages.map((m) => ({ role: m.role, content: m.content }));
    const result = await sendTherapyMessage(text, historyForServer);
    const replyText = result?.reply || "Sorry, something went wrong. Please try again.";

    setMessages((prev) => [...prev, { role: "assistant", content: replyText }]);
    setLoading(false);

    // Auto-speak the reply if voice mode is on or initiated by voice
    if (fromVoice || voiceEnabled) {
      // Clean markdown symbols for better speech
      const cleanText = replyText
        .replace(/\*+/g, "")
        .replace(/#+/g, "")
        .replace(/\n{2,}/g, ". ")
        .replace(/\n/g, ". ");
      speak(cleanText, fromVoice);
    }
  };

  // Keep ref up to date
  useEffect(() => {
    sendMessageRef.current = sendMessage;
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    const input = e.currentTarget.prompt.value.trim();
    if (!input) return;
    e.currentTarget.reset();
    sendMessage(input, false);
  };

  const sendQuick = (text) => sendMessage(text, false);

  const toggleVoice = () => {
    if (voiceEnabled) synth?.cancel();
    setVoiceEnabled(!voiceEnabled);
  };

  const stopSpeaking = () => {
    synth?.cancel();
    setIsSpeaking(false);
  };

  return (
    <main className="min-h-screen bg-gray-100 flex items-center justify-center p-4 sm:p-6">
      <div className="bg-white rounded-2xl shadow-xl p-5 sm:p-6 w-full max-w-xl">

        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <h1 className="text-2xl sm:text-3xl font-bold gradient-title inline-block">Therapist Chatbot</h1>
          <div className="flex items-center gap-2">
            {/* Voice toggle */}
            <button
              type="button"
              onClick={toggleVoice}
              className={`p-2 rounded-full transition-all ${voiceEnabled
                ? "bg-mindease-100 text-mindease-600 hover:bg-mindease-200"
                : "bg-gray-100 text-gray-400 hover:bg-gray-200"
                }`}
              title={voiceEnabled ? "Disable voice replies" : "Enable voice replies"}
            >
              {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Chat area */}
        <div className="h-80 sm:h-96 overflow-y-auto mb-4 space-y-4 p-3 bg-gray-50 rounded-xl border border-gray-100">
          {messages.map((m, i) => (
            <ChatMessage key={i} role={m.role} content={m.content} />
          ))}
          <div ref={endRef} />
          {loading && (
            <div className="flex items-center gap-2 text-gray-400 italic text-sm">
              <span className="flex gap-1">
                <span className="w-1.5 h-1.5 bg-mindease-400 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                <span className="w-1.5 h-1.5 bg-mindease-400 rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                <span className="w-1.5 h-1.5 bg-mindease-400 rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
              </span>
              Thinking...
            </div>
          )}
          {isSpeaking && (
            <div className="flex items-center gap-2">
              <button
                onClick={stopSpeaking}
                className="text-xs text-mindease-600 bg-mindease-50 px-3 py-1 rounded-full hover:bg-mindease-100 transition flex items-center gap-1"
              >
                <VolumeX className="w-3 h-3" /> Stop speaking
              </button>
            </div>
          )}
        </div>

        {/* Live transcript preview */}
        {isListening && transcript && (
          <div className="mb-3 px-3 py-2 bg-mindease-50 border border-mindease-200 rounded-xl text-sm text-mindease-800 animate-pulse">
            🎙️ <span className="font-medium">{transcript}</span>
          </div>
        )}

        {/* Quick actions */}
        <div className="flex flex-wrap gap-2 mb-3">
          <button
            onClick={() => sendQuick("I feel anxious — can you guide me through a short breathing exercise?")}
            className="px-3 py-1.5 bg-mindease-50 text-mindease-700 rounded-full text-xs font-medium border border-mindease-200 hover:bg-mindease-100 transition"
          >
            🌬️ Breathing
          </button>
          <button
            onClick={() => sendQuick("I am feeling low and unmotivated — can you give a short motivational quote and prompt?")}
            className="px-3 py-1.5 bg-accent-100 text-green-700 rounded-full text-xs font-medium border border-green-200 hover:bg-green-100 transition"
          >
            💪 Motivation
          </button>
          <button
            onClick={() => sendQuick("I want a short gratitude prompt to reflect on today.")}
            className="px-3 py-1.5 bg-yellow-50 text-yellow-700 rounded-full text-xs font-medium border border-yellow-200 hover:bg-yellow-100 transition"
          >
            🙏 Gratitude
          </button>
        </div>

        {/* Input area */}
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            name="prompt"
            type="text"
            placeholder={isListening ? "Listening..." : "Type your message..."}
            className="flex-grow p-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-mindease-400 focus:border-transparent outline-none text-sm"
            disabled={loading || isListening}
          />

          {/* Mic button */}
          <button
            type="button"
            onClick={isListening ? stopListening : startListening}
            disabled={loading}
            className={`p-3 rounded-xl transition-all duration-200 ${isListening
              ? "bg-red-500 text-white shadow-lg shadow-red-200 animate-pulse hover:bg-red-600"
              : "bg-gray-100 text-gray-600 hover:bg-mindease-100 hover:text-mindease-600"
              } disabled:opacity-50`}
            title={isListening ? "Stop recording" : "Start voice input"}
          >
            {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          {/* Send button */}
          <button
            type="submit"
            disabled={loading || isListening}
            className="p-3 rounded-xl bg-gradient-to-r from-mindease-500 to-accent-500 text-white hover:shadow-lg transition-all active:scale-95 disabled:opacity-50"
          >
            <Send className="w-5 h-5" />
          </button>
        </form>

        {/* Browser support note */}
        {!SpeechRecognition && (
          <p className="text-[11px] text-gray-400 mt-2 text-center">
            Voice input requires Chrome or Edge browser.
          </p>
        )}
      </div>
    </main>
  );
}
