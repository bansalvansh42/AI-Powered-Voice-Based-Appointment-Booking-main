import Vapi from "@vapi-ai/web";

export const vapi = new Vapi(import.meta.env.VITE_VAPI_API_KEY);
const assistantId = import.meta.env.VITE_ASSISTANT_ID;

let currentCallId = null;

export const getCurrentCallId = () => currentCallId;

export const startAssistant = async () => {
    try {
        const response = await vapi.start(assistantId);
        if (!response?.id) {
            throw new Error("Failed to start call — no call ID returned from VAPI");
        }
        currentCallId = response.id;
        console.log("VAPI Assistant started:", currentCallId);
        return currentCallId;
    } catch (error) {
        console.error("Error starting VAPI assistant:", error);
        throw error;
    }
};

export const stopAssistant = async () => {
    try {
        await vapi.stop();
        console.log("VAPI Assistant stopped");
    } catch (error) {
        console.error("Error stopping VAPI assistant:", error);
        throw error;
    }
};
