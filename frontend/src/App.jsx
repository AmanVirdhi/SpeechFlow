
import { useState, useRef, useEffect } from "react";
import axios from "axios";
import { GoogleGenAI } from "@google/genai";
import "./App.css";

const MODEL = "gemini-3.5-transcribe-live";
const BACKEND_URL = import.meta.env.PROD
  ? "https://speechflow-api-t7lr.onrender.com"
  : "http://localhost:8080";

  function getHistoryKey() {
  let key = localStorage.getItem("speechflow_history_key");

  if (!key) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));

    key = Array.from(bytes)
      .map(byte => byte.toString(16).padStart(2, "0"))
      .join("");

    localStorage.setItem("speechflow_history_key", key);
  }

  return key;
}

function downsampleAudio(input, inputRate, outputRate = 16000) {
  if (inputRate === outputRate) {
    return input;
  }

  const ratio = inputRate / outputRate;
  const outputLength = Math.floor(input.length / ratio);
  const output = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const position = i * ratio;
    const before = Math.floor(position);
    const after = Math.min(before + 1, input.length - 1);
    const weight = position - before;

    output[i] =
      input[before] * (1 - weight) +
      input[after] * weight;
  }

  return output;
}

function convertToPCM16(audioData) {
  const pcm = new Int16Array(audioData.length);

  for (let i = 0; i < audioData.length; i++) {
    const sample = Math.max(-1, Math.min(1, audioData[i]));

    pcm[i] =
      sample < 0
        ? sample * 0x8000
        : sample * 0x7fff;
  }

  return pcm;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";

  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }

  return window.btoa(binary);
}

function App() {
  const [language, setLanguage] = useState("English");
  const [transcription, setTranscription] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [message, setMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [history, setHistory] = useState([]);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const sessionRef = useRef(null);
  const streamRef = useRef(null);
  const audioContextRef = useRef(null);
  const sourceRef = useRef(null);
  const processorRef = useRef(null);
  const gainRef = useRef(null);

  const finalTranscriptRef = useRef("");
  const recordingStartRef = useRef(null);

  // START RECORDING
  const startRecording = async () => {
    try {
      setMessage("Requesting microphone permission...");

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Microphone is not supported by this browser.");
      }

      // 1. Get microphone permission
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true
        }
      });

      streamRef.current = stream;

      setMessage("Connecting to Gemini...");

      // 2. Generate temporary token from Spring Boot
      const tokenResponse = await axios.post(
        `${BACKEND_URL}/api/gemini/token`,
        {language}
      );

      const token = tokenResponse.data.token;

      if (!token) {
        throw new Error("Gemini token was not received.");
      }

      // 3. Create Gemini client using temporary token
      const ai = new GoogleGenAI({
        apiKey: token,
        httpOptions: {
          apiVersion: "v1alpha"
        }
      });

      // 4. Connect to Gemini Live API
      const session = await ai.live.connect({
        model: MODEL,

        config: {
          responseModalities: ["TEXT"],
          inputAudioTranscription: {
          languageCodes:
            language === "English"
              ? ["en-IN"]
              : language === "Hindi"
                ? ["hi-IN"]
                : []
        }
        },

        callbacks: {
          onopen: () => {
            setMessage("Gemini connected. Start speaking!");
          },

          onmessage: (response) => {
            const serverContent = response.serverContent;

            if (!serverContent) return;

            // Interim transcription while speaking
            const interimText =
              serverContent.interimInputTranscription?.text;

            // Final transcription after speech segment
            const finalText =
              serverContent.inputTranscription?.text;

            if (finalText) {
              const previous = finalTranscriptRef.current;

              finalTranscriptRef.current =
                previous +
                (previous && !previous.endsWith(" ") ? " " : "") +
                finalText.trim();

              setTranscription(finalTranscriptRef.current);
            } else if (interimText) {
              const previous = finalTranscriptRef.current;

              setTranscription(
                previous +
                (previous && !previous.endsWith(" ") ? " " : "") +
                interimText
              );
            }
          },

          onerror: (error) => {
            console.error("Gemini WebSocket error:", error);
            setMessage("Gemini connection error. Check browser console.");
          },

          onclose: (event) => {
            console.log(
              "Gemini connection closed:",
              event.code,
              event.reason
            );
          }
        }
      });

      sessionRef.current = session;

      // 5. Create AudioContext
      const audioContext = new AudioContext();

      audioContextRef.current = audioContext;

      // Resume audio context if browser suspended it
      await audioContext.resume();

      const source = audioContext.createMediaStreamSource(stream);

      sourceRef.current = source;

      // Process microphone audio in chunks
      const processor = audioContext.createScriptProcessor(
        4096,
        1,
        1
      );

      processorRef.current = processor;

      // Keep processor connected without playing microphone audio
      const gain = audioContext.createGain();

      gain.gain.value = 0;

      gainRef.current = gain;

      // 6. Convert microphone audio to PCM 16 kHz
      processor.onaudioprocess = (event) => {
        if (!sessionRef.current) return;

        try {
          const inputAudio =
            event.inputBuffer.getChannelData(0);

          const downsampled = downsampleAudio(
            inputAudio,
            audioContext.sampleRate,
            16000
          );

          const pcmAudio = convertToPCM16(downsampled);

          const base64Audio = arrayBufferToBase64(
            pcmAudio.buffer
          );

          // 7. Send audio to Gemini
          sessionRef.current.sendRealtimeInput({
            audio: {
              data: base64Audio,
              mimeType: "audio/pcm;rate=16000"
            }
          });

        } catch (error) {
          console.error("Audio streaming error:", error);
        }
      };

      source.connect(processor);
      processor.connect(gain);
      gain.connect(audioContext.destination);

      recordingStartRef.current = Date.now();

      setIsRecording(true);
      setMessage("Microphone active. Speak now!");

    } catch (error) {
      console.error("Recording error:", error);

      setMessage(
        error.response?.data?.message ||
        error.message ||
        "Unable to start recording."
      );

      stopMicrophone();
      sessionRef.current?.close();
      sessionRef.current = null;

      setIsRecording(false);
    }
  };

  // STOP MICROPHONE AND AUDIO PROCESSING
  const stopMicrophone = () => {
    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      processorRef.current.disconnect();
      processorRef.current = null;
    }

    sourceRef.current?.disconnect();
    sourceRef.current = null;

    gainRef.current?.disconnect();
    gainRef.current = null;

    streamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });

    streamRef.current = null;

    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
  };

  // STOP RECORDING
  const stopRecording = () => {
    try {
      // Notify Gemini that audio stream has ended
      if (sessionRef.current) {
        sessionRef.current.sendRealtimeInput({
          audioStreamEnd: true
        });

        const oldSession = sessionRef.current;

        // Allow final transcription event to arrive
        window.setTimeout(() => {
          oldSession.close();
        }, 1200);

        sessionRef.current = null;
      }

      stopMicrophone();

      setIsRecording(false);
      setMessage("Recording stopped.");

    } catch (error) {
      console.error("Stop recording error:", error);
      stopMicrophone();
      setIsRecording(false);
      setMessage("Recording stopped.");
    }
  };

  const loadHistory = async () => {
  try {
    setIsHistoryLoading(true);
    setHistoryError("");

    const response = await axios.get(
      `${BACKEND_URL}/api/transcriptions`,
      {
        headers: {
          "X-History-Key": getHistoryKey()
        }
      }
    );

    setHistory(response.data);

  } catch {
    setHistoryError("Unable to load transcription history.");
  } finally {
    setIsHistoryLoading(false);
  }
};

useEffect(() => {
  loadHistory();
}, []);

  // SAVE TRANSCRIPTION TO POSTGRESQL
  const saveTranscription = async () => {
    if (!transcription.trim()) {
      alert("Please record or enter some transcription text.");
      return;
    }

    try {
      setIsSaving(true);

      const duration = recordingStartRef.current
        ? Math.max(
            1,
            Math.round(
              (Date.now() - recordingStartRef.current) / 1000
            )
          )
        : 0;

      const payload = {
        title: `SpeechFlow ${new Date().toLocaleString()}`,
        content: transcription.trim(),
        language: language,
        duration: duration
      };

      await axios.post(
        `${BACKEND_URL}/api/transcriptions`,
        payload,
        {
          headers: {
            "X-History-Key": getHistoryKey()
          }
        }
      );

      await loadHistory();

      alert("Transcription saved successfully!");

      setMessage("Transcription saved to database.");

    } catch (error) {
      console.error("Save error:", error);

      alert(
        error.response?.data?.message ||
        "Unable to save transcription. Please check backend."
      );

    } finally {
      setIsSaving(false);
    }
  };

  // CLEAR TRANSCRIPTION
  const clearTranscription = () => {
    if (isRecording) {
      stopRecording();
    }

    finalTranscriptRef.current = "";
    setTranscription("");
    setMessage("");
    recordingStartRef.current = null;
  };

  // RELEASE RESOURCES WHEN COMPONENT UNMOUNTS
  useEffect(() => {
    return () => {
      stopMicrophone();
      sessionRef.current?.close();
      sessionRef.current = null;
    };
  }, []);

  return (
    <div className="container">

      <header>
        <h1>SpeechFlow</h1>
        <p>Real-Time Speech to Text Application</p>
      </header>

      <main>
        <h2>Live Transcription</h2>

        <div className="language-section">
          <label>Select Language:</label>

          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            disabled={isRecording}
          >
            <option value="English">English</option>
            <option value="Hindi">Hindi</option>
            <option value="Hinglish">Hinglish</option>
          </select>
        </div>

        <div className="recording-box">

          <div className="microphone">
            🎤
          </div>

          <h3>
            {isRecording ? "Recording..." : "Ready to Record"}
          </h3>

          <p>
            {isRecording
              ? "Speak something. Gemini is transcribing your voice."
              : "Click Start Recording to begin"}
          </p>

          <div className="buttons">
            <button
              className="start-btn"
              onClick={startRecording}
              disabled={isRecording}
            >
              Start Recording
            </button>

            <button
              className="stop-btn"
              onClick={stopRecording}
              disabled={!isRecording}
            >
              Stop Recording
            </button>
          </div>

          {message && (
            <p className="recording-message">
              {message}
            </p>
          )}

        </div>

        <div className="transcription-section">
          <h3>Your Transcription</h3>

          <textarea
            value={transcription}
            onChange={(e) => {
              setTranscription(e.target.value);
              finalTranscriptRef.current = e.target.value;
            }}
            placeholder="Your transcribed text will appear here..."
            rows="6"
          />

          <div className="buttons">
            <button
              className="save-btn"
              onClick={saveTranscription}
              disabled={isSaving}
            >
              {isSaving ? "Saving..." : "Save Transcription"}
            </button>

            <button
              className="clear-btn"
              onClick={clearTranscription}
            >
              Clear
            </button>
          </div>
        </div>

      </main>
      <section className="history-section">

  <h2>Transcription History</h2>

  {isHistoryLoading && <p>Loading history...</p>}

  {historyError && (
    <p>{historyError}</p>
  )}

  {!isHistoryLoading &&
    !historyError &&
    history.length === 0 && (
      <p>No saved transcriptions yet.</p>
    )}

  {history.map((item) => (
    <div className="history-card" key={item.id}>

      <h3>{item.title}</h3>

      <div className="history-meta">
        <span>{item.language}</span>

        <span>
          {item.createdAt?.replace("T", " ").slice(0, 16)}
        </span>
      </div>

      <p className="history-content">
        {item.content}
      </p>

      <button
        className="copy-btn"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(item.content);
            alert("Transcription copied!");
          } catch {
            alert("Unable to copy transcription.");
          }
        }}
      >
        Copy Text
      </button>

    </div>
  ))}

</section>
    </div>
  );
}

export default App;