import { useState, useEffect, useRef, useCallback } from "react";
import { vapi, startAssistant, stopAssistant, getCurrentCallId } from "./ai";
import ActiveCallDetails from "./call/ActiveCallDetails";
import MicButton from "./call/MicButton";

const logStyles = {
  vapi: "color: #ff5722; font-weight: bold; background: #222; padding: 2px 5px; border-radius: 3px;",
  info: "color: #00bcd4; font-weight: bold;",
  success: "color: #4caf50; font-weight: bold; background: #112a12; padding: 2px 5px; border-radius: 3px;",
  error: "color: #f44336; font-weight: bold; background: #2a1111; padding: 2px 5px; border-radius: 3px;",
  warn: "color: #ffeb3b; font-weight: bold; background: #2a2a11; padding: 2px 5px; border-radius: 3px;"
};

function App() {
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [assistantIsSpeaking, setAssistantIsSpeaking] = useState(false);
  const [volumeLevel, setVolumeLevel] = useState(0);
  const [callId, setCallId] = useState("");
  const [callResult, setCallResult] = useState(null);
  const [loadingResult, setLoadingResult] = useState(false);
  const [error, setError] = useState(null);
  const [isRecording, setIsRecording] = useState(false);
  const reportReceivedRef = useRef(false);
  const pollTimeoutRef = useRef(null);
  const callIdRef = useRef("");

  const applyCallResult = useCallback((data) => {
    if (data.analysis?.structuredData && Object.keys(data.analysis.structuredData).length > 0) {
      console.log("%c[App] Structured data successfully processed and applied: %o", logStyles.success, data);
      reportReceivedRef.current = true;
      if (pollTimeoutRef.current) {
        console.log("%c[App] Clearing active polling timeout.", logStyles.info);
        clearTimeout(pollTimeoutRef.current);
      }
      setCallResult(data);
      setLoadingResult(false);
      return true;
    }
    return false;
  }, []);

  const submitCallAnalysis = useCallback(async (analysis, id) => {
    if (!analysis?.structuredData) {
      console.warn("%c[App] Received submitCallAnalysis call but structuredData is missing.", logStyles.warn);
      return;
    }

    console.log("%c[App] Submitting end-of-call report analysis to backend...", logStyles.info, analysis);
    setLoadingResult(true);
    setError(null);

    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL}/call-details`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ analysis, call_id: id || callIdRef.current }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || `HTTP error! status: ${response.status}`);
      }

      applyCallResult(data);
    } catch (err) {
      console.error("%c[App] Error submitting call analysis: %o", logStyles.error, err);
      setError(err.message || "Failed to process call details");
      setLoadingResult(false);
    }
  }, [applyCallResult]);

  const pollCallDetails = useCallback((id, attempt = 0) => {
    if (reportReceivedRef.current) {
      console.log("%c[App] Polling skipped. Report already received.", logStyles.success);
      return;
    }

    const activeCallId = id || callIdRef.current || getCurrentCallId();

    if (!activeCallId) {
      console.warn("%c[App] Polling aborted. No active call ID available.", logStyles.warn);
      setLoadingResult(false);
      setError("No call ID available. Please start a new call and try again.");
      return;
    }

    if (attempt === 0) {
      console.log("%c[App] Initiating call details polling for ID: %s", logStyles.info, activeCallId);
      setLoadingResult(true);
      setError(null);
    } else {
      console.log("%c[App] Polling attempt #%d for ID: %s", logStyles.info, attempt, activeCallId);
    }

    fetch(`${import.meta.env.VITE_API_URL}/call-details?call_id=${encodeURIComponent(activeCallId)}`)
      .then((response) => response.json().then((data) => ({ ok: response.ok, status: response.status, data })))
      .then(({ ok, status, data }) => {
        if (reportReceivedRef.current) {
          console.log("%c[App] Poll request returned, but report was already received via socket. Discarding result.", logStyles.info);
          return;
        }

        if (!ok) {
          throw new Error(data.error || `HTTP error! status: ${status}`);
        }

        if (applyCallResult(data)) {
          return;
        }

        if (attempt < 15) {
          console.log("%c[App] Structured data not ready yet. Scheduling next poll attempt in 3s...", logStyles.info);
          pollTimeoutRef.current = setTimeout(() => pollCallDetails(activeCallId, attempt + 1), 3000);
        } else {
          console.error("%c[App] Polling timed out after 15 attempts.", logStyles.error);
          setLoadingResult(false);
          setError("Structured data not ready yet. Check that Structured Data is enabled in your VAPI assistant.");
        }
      })
      .catch((err) => {
        if (reportReceivedRef.current) {
          console.log("%c[App] Poll request failed, but report was already received via socket. Ignoring error: %o", logStyles.info, err);
          return;
        }
        console.error("%c[App] Error polling call details: %o", logStyles.error, err);
        setError(err.message || "Failed to fetch call details");
        setLoadingResult(false);
      });
  }, [applyCallResult]);

  useEffect(() => {
    vapi
      .on("call-start", () => {
        console.log("%c[VAPI] Call start event fired", logStyles.vapi);
        reportReceivedRef.current = false;
        setLoading(false);
        setStarted(true);
        setError(null);
      })
      .on("call-end", () => {
        console.log("%c[VAPI] Call end event fired. Current call ID: %s", logStyles.vapi, callIdRef.current);
        setStarted(false);
        setLoading(false);
        if (!reportReceivedRef.current) {
          console.log("%c[VAPI] Report not yet received via socket. Initiating polling loop...", logStyles.info);
          pollCallDetails(callIdRef.current);
        } else {
          console.log("%c[VAPI] Report already received via socket. No polling needed.", logStyles.success);
        }
      })
      .on("message", (message) => {
        console.log("%c[VAPI] Message received: %o", logStyles.vapi, message);
        if (message?.type === "end-of-call-report" && message.analysis) {
          console.log("%c[VAPI] Received end-of-call-report message: %o", logStyles.success, message.analysis);
          submitCallAnalysis(message.analysis, message.call?.id);
        }
        if (message?.call?.id) {
          callIdRef.current = message.call.id;
          setCallId(message.call.id);
        }
      })
      .on("speech-start", () => {
        setAssistantIsSpeaking(true);
      })
      .on("speech-end", () => {
        setAssistantIsSpeaking(false);
      })
      .on("volume-level", (level) => {
        setVolumeLevel(level);
      })
      .on("error", (err) => {
        console.error("%c[VAPI] VAPI SDK error event: %o", logStyles.error, err);
        setError(err.message || "An error occurred with the voice assistant");
        setLoading(false);
        setStarted(false);
      });

    return () => {
      if (pollTimeoutRef.current) {
        clearTimeout(pollTimeoutRef.current);
      }
      vapi.removeAllListeners();
    };
  }, [pollCallDetails, submitCallAnalysis]);

  const handleStart = async () => {
    setIsRecording(true);
    setCallResult(null);
    reportReceivedRef.current = false;
    try {
      setLoading(true);
      setError(null);
      const id = await startAssistant();
      console.log("Assistant started with call ID:", id);
      callIdRef.current = id;
      setCallId(id);
    } catch (error) {
      console.error("Error starting assistant:", error);
      setError(error.message || "Failed to start the voice assistant");
      setLoading(false);
      setIsRecording(false);
    }
  };

  const handleStop = async () => {
    try {
      await stopAssistant();
      // getCallDetails will be called by the call-end event
    } catch (error) {
      console.error("Error stopping assistant:", error);
      setError(error.message || "Failed to stop the voice assistant");
    }
  };

  // Add this useEffect to handle recording state
  useEffect(() => {
    if (!callId) {
      setIsRecording(false);
    }
  }, [callId]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-primary-dark via-primary to-primary p-6 md:p-8 lg:p-12">
      <div className="max-w-4xl mx-auto">
        <div className="bg-secondary-dark/30 backdrop-blur-lg rounded-2xl md:rounded-3xl p-6 md:p-8 lg:p-10 shadow-2xl">
          <div className="text-center mb-8">
            <h1 className="text-3xl md:text-4xl lg:text-5xl font-bold text-white mb-4">
              AI Voice Assistant
            </h1>
            <p className="text-gray-300 text-lg md:text-xl max-w-2xl mx-auto">
              Your intelligent appointment scheduling assistant
            </p>
          </div>

          {/* Instructions Section */}
          {!started && !loading && !loadingResult && !callResult && (
            <div className="instructions">
              <h2>How to Use</h2>
              <ul>
                <li>Click the microphone button below to start your conversation</li>
                <li>Speak clearly about the appointment you'd like to schedule</li>
                <li>Include your name, email, preferred date, and time</li>
                <li>The AI will guide you through the scheduling process</li>
              </ul>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="bg-red-500/10 border border-red-500 text-red-500 px-6 py-4 rounded-lg mb-6">
              <p className="font-medium">Error: {error}</p>
            </div>
          )}

          {/* Loading State */}
          {loading && (
            <div className="flex flex-col items-center justify-center py-8">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-white mb-4"></div>
              <p className="text-white text-lg">Initializing voice assistant...</p>
            </div>
          )}

          {/* Start Call Button */}
          {!started && !loading && !loadingResult && !callResult && (
            <MicButton 
              isRecording={isRecording}
              onClick={handleStart}
            />
          )}

          {/* Active Call Details */}
          {started && (
            <ActiveCallDetails
              assistantIsSpeaking={assistantIsSpeaking}
              volumeLevel={volumeLevel}
              endCallCallback={handleStop}
            />
          )}

          {/* Call Results */}
          {!loadingResult && callResult && (
            <div className="bg-secondary-dark/50 backdrop-blur-sm rounded-xl md:rounded-2xl p-4 sm:p-5 md:p-6">
              <h2 className="text-xl md:text-2xl font-semibold text-white mb-4 md:mb-6">
                Interview Details
              </h2>
              <div className="overflow-hidden rounded-lg">
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <tbody className="divide-y divide-secondary-dark/60">
                      <tr className="hover:bg-secondary-dark/40 transition-colors">
                        <td className="py-3 md:py-4 px-4 md:px-6 text-secondary font-medium whitespace-nowrap">
                          Name:
                        </td>
                        <td className="py-3 md:py-4 px-4 md:px-6 text-white break-words">
                          {callResult.analysis.structuredData.name || "—"}
                        </td>
                      </tr>
                      <tr className="hover:bg-secondary-dark/40 transition-colors">
                        <td className="py-3 md:py-4 px-4 md:px-6 text-secondary font-medium whitespace-nowrap">
                          Email:
                        </td>
                        <td className="py-3 md:py-4 px-4 md:px-6 text-white break-words">
                          {callResult.analysis.structuredData.email || "Not collected"}
                        </td>
                      </tr>
                      <tr className="hover:bg-secondary-dark/40 transition-colors">
                        <td className="py-3 md:py-4 px-4 md:px-6 text-secondary font-medium whitespace-nowrap">
                          Date:
                        </td>
                        <td className="py-3 md:py-4 px-4 md:px-6 text-white">
                          <div className="break-words">
                            {callResult.analysis.structuredData.displayDate?.relative || callResult.analysis.structuredData.date}
                          </div>
                          {callResult.analysis.structuredData.displayDate?.formatted && (
                            <div className="text-gray-400 text-sm mt-1">
                              {callResult.analysis.structuredData.displayDate.formatted}
                            </div>
                          )}
                        </td>
                      </tr>
                      <tr className="hover:bg-secondary-dark/40 transition-colors">
                        <td className="py-3 md:py-4 px-4 md:px-6 text-secondary font-medium whitespace-nowrap">
                          Time:
                        </td>
                        <td className="py-3 md:py-4 px-4 md:px-6 text-white break-words">
                          {callResult.analysis.structuredData.time}
                        </td>
                      </tr>
                      <tr className="hover:bg-secondary-dark/40 transition-colors">
                        <td className="py-3 md:py-4 px-4 md:px-6 text-secondary font-medium whitespace-nowrap">
                          Purpose:
                        </td>
                        <td className="py-3 md:py-4 px-4 md:px-6 text-white break-words">
                          {callResult.analysis.structuredData.purpose}
                        </td>
                      </tr>
                      <tr className="hover:bg-secondary-dark/40 transition-colors">
                        <td className="py-3 md:py-4 px-4 md:px-6 text-secondary font-medium whitespace-nowrap">
                          Call ID:
                        </td>
                        <td className="py-3 md:py-4 px-4 md:px-6 text-white break-words">
                          {callId || callIdRef.current || "—"}
                        </td>
                      </tr>
                      {callResult.analysis.structuredData.calendarLink && (
                        <tr className="hover:bg-secondary-dark/40 transition-colors">
                          <td className="py-3 md:py-4 px-4 md:px-6 text-secondary font-medium whitespace-nowrap">
                            Calendar Event:
                          </td>
                          <td className="py-3 md:py-4 px-4 md:px-6 text-white break-words">
                            <a 
                              href={callResult.analysis.structuredData.calendarLink} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="text-blue-400 hover:text-blue-300 underline"
                            >
                              View in Google Calendar
                            </a>
                          </td>
                        </tr>
                      )}
                      {callResult.analysis.appointment && (
                        <tr className="hover:bg-secondary-dark/40 transition-colors">
                          <td className="py-3 md:py-4 px-4 md:px-6 text-secondary font-medium whitespace-nowrap">
                            Booking Status:
                          </td>
                          <td className="py-3 md:py-4 px-4 md:px-6 break-words">
                            {callResult.analysis.appointment.success ? (
                              <span className="text-green-400 font-semibold">
                                ✓ {callResult.analysis.appointment.message}
                              </span>
                            ) : (
                              <div className="flex flex-col gap-2">
                                <span className="text-red-400 font-semibold">
                                  ✗ {callResult.analysis.appointment.message}
                                </span>
                                {callResult.analysis.appointment.error && (
                                  <span className="text-xs text-red-300/80">
                                    Detail: {callResult.analysis.appointment.error}
                                  </span>
                                )}
                                {callResult.analysis.appointment.authUrl && (
                                  <a 
                                    href={callResult.analysis.appointment.authUrl} 
                                    target="_blank" 
                                    rel="noopener noreferrer" 
                                    className="mt-2 inline-block bg-blue-600 hover:bg-blue-500 text-white font-medium py-1.5 px-4 rounded text-sm text-center transition-colors w-fit"
                                  >
                                    Authorize Google Calendar
                                  </a>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Loading Overlay */}
          {(loading || loadingResult) && (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center">
              <div className="w-12 h-12 md:w-16 md:h-16 border-4 border-primary-light border-t-transparent rounded-full animate-spin"></div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
