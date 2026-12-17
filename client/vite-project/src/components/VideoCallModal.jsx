// src/components/VideoCallModal.jsx
import React, { useEffect, useRef, useState } from "react";
import {
  Phone, PhoneOff, Video, VideoOff, Mic, MicOff, PhoneIncoming,
} from "lucide-react";

const ICE_SERVERS = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

export default function VideoCallModal({
  socket, roomId, userId, userName, userAvatar,
  remoteAvatar, remoteName, callType: propCallType,
  callState, incomingData, onClose, onCallAccepted,
}) {
  const localVideoRef = useRef(null);
  const remoteMediaRef = useRef(null);
  const peerRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);       // dedicated remote stream ref
  const iceCandidateBuffer = useRef([]);       // ONLY ICE candidates
  const pendingOfferRef = useRef(null);        // buffered offer (separate from ICE)
  const timerRef = useRef(null);
  const mountedRef = useRef(true);

  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [status, setStatus] = useState(
    callState === "outgoing" ? "calling" : callState === "incoming" ? "ringing" : "connecting"
  );

  const activeCallType = callState === "incoming" ? incomingData?.callType : propCallType;
  const isCaller = callState === "outgoing";

  const fmt = (s) => {
    const m = Math.floor(s / 60).toString().padStart(2, "0");
    const sec = (s % 60).toString().padStart(2, "0");
    return `${m}:${sec}`;
  };

  const stopAllTracks = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
  };

  const closePeer = () => {
    if (peerRef.current) {
      peerRef.current.ontrack = null;
      peerRef.current.onicecandidate = null;
      peerRef.current.onconnectionstatechange = null;
      peerRef.current.close();
      peerRef.current = null;
    }
  };

  const fullCleanup = () => {
    clearInterval(timerRef.current);
    timerRef.current = null;
    stopAllTracks();
    closePeer();
    iceCandidateBuffer.current = [];
    pendingOfferRef.current = null;
  };

  const endCall = () => {
    console.log("[CALL] endCall");
    socket.emit("call_ended", { room: roomId });
    fullCleanup();
    onClose();
  };

  const rejectCall = () => {
    console.log("[CALL] rejectCall");
    socket.emit("call_rejected", { room: roomId });
    onClose();
  };

  // ── Attach remote stream to the media element ───────────────
  const attachRemoteStream = (stream) => {
    remoteStreamRef.current = stream;
    const el = remoteMediaRef.current;
    if (!el) { console.warn("[CALL] no remote media element"); return; }
    el.srcObject = stream;
    // Explicitly play to bypass autoplay restrictions
    const playPromise = el.play();
    if (playPromise) {
      playPromise.catch((err) => {
        console.warn("[CALL] autoplay blocked, retrying on user gesture:", err);
        // Retry play on next user interaction
        const retry = () => {
          el.play().catch(() => {});
          document.removeEventListener("click", retry);
        };
        document.addEventListener("click", retry);
      });
    }
  };

  // ── Get media ───────────────────────────────────────────────
  const getMedia = async () => {
    const constraints = activeCallType === "video"
      ? { video: { width: 640, height: 480 }, audio: true }
      : { video: false, audio: true };
    console.log("[CALL] getUserMedia", JSON.stringify(constraints));
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    localStreamRef.current = stream;
    if (localVideoRef.current) localVideoRef.current.srcObject = stream;
    console.log("[CALL] got local stream, tracks:", stream.getTracks().map(t => t.kind).join(", "));
    return stream;
  };

  // ── Create peer connection ──────────────────────────────────
  const createPeerConnection = (stream) => {
    console.log("[CALL] createPeerConnection");
    const pc = new RTCPeerConnection(ICE_SERVERS);

    stream.getTracks().forEach((track) => {
      console.log("[CALL] addTrack:", track.kind);
      pc.addTrack(track, stream);
    });

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        console.log("[CALL] sending ICE candidate");
        socket.emit("webrtc_signal", {
          room: roomId,
          signal: { type: "ice-candidate", candidate: e.candidate },
        });
      }
    };

    // Handle incoming remote tracks
    pc.ontrack = (e) => {
      console.log("[CALL] ontrack:", e.track.kind, "streams:", e.streams.length);
      if (e.streams && e.streams[0]) {
        attachRemoteStream(e.streams[0]);
      } else {
        // Fallback: build a MediaStream from individual tracks
        console.log("[CALL] ontrack fallback: building stream from track");
        if (!remoteStreamRef.current) {
          remoteStreamRef.current = new MediaStream();
        }
        remoteStreamRef.current.addTrack(e.track);
        attachRemoteStream(remoteStreamRef.current);
      }
    };

    pc.onconnectionstatechange = () => {
      console.log("[CALL] connectionState:", pc.connectionState);
      if (pc.connectionState === "connected" && mountedRef.current) {
        setStatus("connected");
        if (!timerRef.current) {
          setCallDuration(0);
          timerRef.current = setInterval(() => setCallDuration((d) => d + 1), 1000);
        }
      }
      if (pc.connectionState === "failed") {
        console.error("[CALL] WebRTC connection FAILED");
      }
    };

    pc.oniceconnectionstatechange = () => {
      console.log("[CALL] iceConnectionState:", pc.iceConnectionState);
    };

    peerRef.current = pc;
    return pc;
  };

  // ── Flush only ICE candidates ───────────────────────────────
  const flushIceCandidates = async (pc) => {
    const buffered = [...iceCandidateBuffer.current];
    iceCandidateBuffer.current = [];
    console.log("[CALL] flushing", buffered.length, "buffered ICE candidates");
    for (const candidate of buffered) {
      try { await pc.addIceCandidate(candidate); }
      catch (e) { console.warn("[CALL] ICE flush err:", e); }
    }
  };

  // ── Create + send offer ─────────────────────────────────────
  const createAndSendOffer = async (pc) => {
    console.log("[CALL] creating offer");
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    console.log("[CALL] sending offer, SDP length:", offer.sdp.length);
    socket.emit("webrtc_signal", {
      room: roomId,
      signal: { type: "offer", sdp: { type: offer.type, sdp: offer.sdp } },
    });
  };

  // ── Handle offer (callee) ──────────────────────────────────
  const handleOffer = async (pc, sdp) => {
    console.log("[CALL] setting remote description (offer)");
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    await flushIceCandidates(pc);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    console.log("[CALL] sending answer, SDP length:", answer.sdp.length);
    socket.emit("webrtc_signal", {
      room: roomId,
      signal: { type: "answer", sdp: { type: answer.type, sdp: answer.sdp } },
    });
  };

  // ── Handle answer (caller) ─────────────────────────────────
  const handleAnswer = async (pc, sdp) => {
    console.log("[CALL] setting remote description (answer)");
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    await flushIceCandidates(pc);
  };

  // ── Accept incoming call ────────────────────────────────────
  const acceptCall = async () => {
    console.log("[CALL] acceptCall - callee accepting");
    setStatus("connecting");
    try {
      const stream = await getMedia();
      const pc = createPeerConnection(stream);

      // If an offer arrived before the peer was created, process it now
      if (pendingOfferRef.current) {
        console.log("[CALL] processing buffered offer");
        await handleOffer(pc, pendingOfferRef.current);
        pendingOfferRef.current = null;
      }

      socket.emit("call_accepted", { room: roomId, calleeId: userId });
      onCallAccepted();
    } catch (err) {
      console.error("[CALL] acceptCall failed:", err);
      fullCleanup();
      onClose();
    }
  };

  // ── Toggle controls ─────────────────────────────────────────
  const toggleMute = () => {
    if (!localStreamRef.current) return;
    localStreamRef.current.getAudioTracks().forEach((t) => { t.enabled = !t.enabled; });
    setIsMuted((m) => !m);
  };
  const toggleCamera = () => {
    if (!localStreamRef.current) return;
    localStreamRef.current.getVideoTracks().forEach((t) => { t.enabled = !t.enabled; });
    setIsCameraOff((c) => !c);
  };

  // ══════════════════════════════════════════════════════════════
  // MAIN EFFECT
  // ══════════════════════════════════════════════════════════════
  useEffect(() => {
    mountedRef.current = true;
    console.log("[CALL] Modal mounted, callState:", callState, "callType:", activeCallType, "isCaller:", isCaller);

    // ── Socket handlers ─────────────────────────────────────
    const onSignal = async ({ signal }) => {
      console.log("[CALL] received signal:", signal.type);
      const pc = peerRef.current;

      // ── ICE candidate ──
      if (signal.type === "ice-candidate") {
        if (pc && pc.remoteDescription) {
          try {
            await pc.addIceCandidate(signal.candidate);
          } catch (e) {
            console.warn("[CALL] addIceCandidate err:", e);
          }
        } else {
          console.log("[CALL] buffering ICE candidate (no remote desc yet)");
          iceCandidateBuffer.current.push(signal.candidate);
        }
        return;
      }

      // ── Offer (only callee receives this) ──
      if (signal.type === "offer") {
        if (!pc) {
          console.log("[CALL] got offer but no peer yet - saving for later");
          pendingOfferRef.current = signal.sdp;
          return;
        }
        try {
          await handleOffer(pc, signal.sdp);
        } catch (e) {
          console.error("[CALL] handleOffer error:", e);
        }
        return;
      }

      // ── Answer (only caller receives this) ──
      if (signal.type === "answer") {
        if (!pc) {
          console.warn("[CALL] got answer but no peer!");
          return;
        }
        try {
          await handleAnswer(pc, signal.sdp);
        } catch (e) {
          console.error("[CALL] handleAnswer error:", e);
        }
        return;
      }
    };

    const onCallEnded = () => {
      console.log("[CALL] remote ended call");
      fullCleanup();
      if (mountedRef.current) onClose();
    };

    const onCallRejected = () => {
      console.log("[CALL] call rejected");
      fullCleanup();
      if (mountedRef.current) onClose();
    };

    // ── CALLER: get media, wait for call_accepted, then offer ──
    const onCallAcceptedByRemote = async () => {
      console.log("[CALL] *** call_accepted received - creating peer + offer ***");
      if (mountedRef.current) setStatus("connecting");
      try {
        const stream = localStreamRef.current;
        if (!stream) {
          console.error("[CALL] no local stream!");
          return;
        }
        const pc = createPeerConnection(stream);
        await createAndSendOffer(pc);
        if (mountedRef.current) onCallAccepted();
      } catch (err) {
        console.error("[CALL] offer creation failed:", err);
        fullCleanup();
        if (mountedRef.current) onClose();
      }
    };

    const initCaller = async () => {
      try {
        await getMedia();
        console.log("[CALL] caller: media ready, waiting for remote to accept...");
      } catch (err) {
        console.error("[CALL] caller getMedia failed:", err);
        if (mountedRef.current) onClose();
      }
    };

    // Register socket listeners
    socket.on("webrtc_signal", onSignal);
    socket.on("call_ended", onCallEnded);

    if (isCaller) {
      socket.on("call_accepted", onCallAcceptedByRemote);
      socket.on("call_rejected", onCallRejected);
      initCaller();
    }

    return () => {
      mountedRef.current = false;
      socket.off("webrtc_signal", onSignal);
      socket.off("call_ended", onCallEnded);
      socket.off("call_accepted", onCallAcceptedByRemote);
      socket.off("call_rejected", onCallRejected);
      fullCleanup();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ══════════════════════════════════════════════════════════════
  // RENDER
  // ══════════════════════════════════════════════════════════════
  const effectiveName = callState === "incoming" ? (incomingData?.callerName || "Unknown") : (remoteName || "...");
  const effectiveAvatar = callState === "incoming" ? (incomingData?.callerAvatar || remoteAvatar) : remoteAvatar;
  const isActive = status === "connecting" || status === "connected";
  const isVideo = activeCallType === "video";
  const showIncoming = callState === "incoming" && status === "ringing";
  const showOutgoing = callState === "outgoing" && status === "calling";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div
        className="relative w-full max-w-lg mx-4 rounded-3xl overflow-hidden shadow-2xl"
        style={{
          background: "linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%)",
          minHeight: isActive && isVideo ? "520px" : "380px",
        }}
      >
        {/* ALWAYS-PRESENT remote media — plays audio even when visually hidden */}
        <video
          ref={remoteMediaRef}
          autoPlay
          playsInline
          style={
            isActive && isVideo
              ? { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", minHeight: "520px" }
              : { position: "fixed", top: "-9999px", left: "-9999px", width: "1px", height: "1px" }
          }
        />

        {/* Local video PiP */}
        {isVideo && isActive && (
          <div className="absolute top-4 right-4 w-28 h-20 rounded-xl overflow-hidden border-2 border-white/30 shadow-lg z-20 bg-black">
            <video ref={localVideoRef} autoPlay playsInline muted
              className="w-full h-full object-cover" style={{ transform: "scaleX(-1)" }} />
            {isCameraOff && (
              <div className="absolute inset-0 bg-gray-900 flex items-center justify-center">
                <img src={userAvatar} alt="You" className="w-10 h-10 rounded-full object-cover" />
              </div>
            )}
          </div>
        )}

        {/* Center content */}
        <div className="relative z-10 flex flex-col items-center pt-10 pb-4 px-6">
          {!(isActive && isVideo && status === "connected") && (
            <>
              {(showIncoming || showOutgoing || status === "connecting") && (
                <div className="relative mb-4">
                  {(showIncoming || showOutgoing) && (
                    <>
                      <span className="absolute inset-0 rounded-full bg-indigo-400/30 animate-ping" />
                      <span className="absolute inset-2 rounded-full bg-indigo-400/20 animate-ping" style={{ animationDelay: "300ms" }} />
                    </>
                  )}
                  <img src={effectiveAvatar} alt={effectiveName}
                    className="w-24 h-24 rounded-full border-4 border-indigo-400/50 object-cover relative z-10" />
                </div>
              )}

              {status === "connected" && !isVideo && (
                <div className="relative mb-4">
                  <img src={effectiveAvatar} alt={effectiveName}
                    className="w-24 h-24 rounded-full border-4 border-indigo-400/50 object-cover" />
                  <span className="absolute bottom-1 right-1 w-4 h-4 bg-green-400 border-2 border-white rounded-full" />
                </div>
              )}

              <h2 className="text-white text-2xl font-bold mt-2">{effectiveName}</h2>

              {showIncoming && (
                <p className="text-indigo-300 text-sm mt-1 flex items-center gap-1">
                  <PhoneIncoming className="w-4 h-4" /> Incoming {activeCallType} call…
                </p>
              )}
              {showOutgoing && <p className="text-indigo-300 text-sm mt-1 animate-pulse">Calling…</p>}
              {status === "connecting" && <p className="text-indigo-300 text-sm mt-1 animate-pulse">Connecting…</p>}
              {status === "connected" && (
                <p className="text-green-400 text-sm mt-1 font-mono">{fmt(callDuration)}</p>
              )}
            </>
          )}

          {status === "connected" && isVideo && (
            <div className="absolute top-4 left-4 bg-black/50 rounded-full px-3 py-1 z-20">
              <p className="text-green-400 text-xs font-mono">{fmt(callDuration)}</p>
            </div>
          )}
        </div>

        {/* Buttons */}
        <div className="relative z-10 flex items-center justify-center gap-5 pb-10 px-6 mt-4">
          {showIncoming && (
            <>
              <div className="flex flex-col items-center gap-2">
                <button onClick={rejectCall}
                  className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center shadow-lg shadow-red-500/40 transition-all active:scale-95">
                  <PhoneOff className="w-7 h-7 text-white" />
                </button>
                <span className="text-white/70 text-xs">Decline</span>
              </div>
              <div className="flex flex-col items-center gap-2">
                <button onClick={acceptCall}
                  className="w-16 h-16 rounded-full bg-green-500 hover:bg-green-600 flex items-center justify-center shadow-lg shadow-green-500/40 transition-all active:scale-95 animate-bounce">
                  <Phone className="w-7 h-7 text-white" />
                </button>
                <span className="text-white/70 text-xs">Accept</span>
              </div>
            </>
          )}

          {showOutgoing && (
            <div className="flex flex-col items-center gap-2">
              <button onClick={endCall}
                className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center shadow-lg shadow-red-500/40 transition-all active:scale-95">
                <PhoneOff className="w-7 h-7 text-white" />
              </button>
              <span className="text-white/70 text-xs">Cancel</span>
            </div>
          )}

          {isActive && (
            <>
              <div className="flex flex-col items-center gap-2">
                <button onClick={toggleMute}
                  className={`w-14 h-14 rounded-full flex items-center justify-center transition-all active:scale-95 ${isMuted ? "bg-red-500/80 hover:bg-red-600" : "bg-white/20 hover:bg-white/30"}`}>
                  {isMuted ? <MicOff className="w-6 h-6 text-white" /> : <Mic className="w-6 h-6 text-white" />}
                </button>
                <span className="text-white/70 text-xs">{isMuted ? "Unmute" : "Mute"}</span>
              </div>

              {isVideo && (
                <div className="flex flex-col items-center gap-2">
                  <button onClick={toggleCamera}
                    className={`w-14 h-14 rounded-full flex items-center justify-center transition-all active:scale-95 ${isCameraOff ? "bg-red-500/80 hover:bg-red-600" : "bg-white/20 hover:bg-white/30"}`}>
                    {isCameraOff ? <VideoOff className="w-6 h-6 text-white" /> : <Video className="w-6 h-6 text-white" />}
                  </button>
                  <span className="text-white/70 text-xs">{isCameraOff ? "Start Cam" : "Stop Cam"}</span>
                </div>
              )}

              <div className="flex flex-col items-center gap-2">
                <button onClick={endCall}
                  className="w-14 h-14 rounded-full bg-red-500 hover:bg-red-600 flex items-center justify-center shadow-lg shadow-red-500/40 transition-all active:scale-95">
                  <PhoneOff className="w-6 h-6 text-white" />
                </button>
                <span className="text-white/70 text-xs">End Call</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
