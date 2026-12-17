"use server";

import { ApiError, FinishReason, GoogleGenAI } from "@google/genai";
import { buildPrompt, DEFAULT_MODEL } from "@lib/promptBuilder";
import { fetchCountryGDP } from "@lib/countryData";
import { checkRateLimit } from "@lib/rateLimit";
import { AskState } from "@type/askType";

const MODEL = process.env.GEMINI_MODEL ?? DEFAULT_MODEL;
const REQUEST_TIMEOUT_MS = 12_000; // a lookup this small never legitimately takes this long — fail fast instead of hanging the UI

const VERTEX_API_KEY = process.env.VERTEX_API_KEY;
const API_KEY = VERTEX_API_KEY ?? process.env.GEMINI_API_KEY;

// Reused across requests so each one does not repeat client setup.
const ai = new GoogleGenAI({ vertexai: Boolean(VERTEX_API_KEY), apiKey: API_KEY });
const MAX_QUESTION_LENGTH = 500;

const failed = (question: string, error: string): AskState => ({ status: "error", question, error });

// Shaped for useActionState: (previous state, form data) -> next state. The previous answer is never
// read — each question is independent — but the parameter is part of the signature React calls with.
export async function askQuestion(_prevState: AskState, formData: FormData): Promise<AskState> {
    const submitted = formData.get("question");
    const question = typeof submitted === "string" ? submitted.trim() : "";

    if (!question) {
        return failed("", "A question is required.");
    }
    if (question.length > MAX_QUESTION_LENGTH) {
        return failed(question, `Keep the question under ${MAX_QUESTION_LENGTH} characters.`);
    }
    if (!API_KEY) {
        return failed(question, "The AI service is not configured.");
    }

    // After validation so rejected input never uses up a visitor's quota, and before any work that costs money.
    const retryAfter = await checkRateLimit();
    if (retryAfter !== undefined) {
        const describeWait = (seconds: number) => {
            if (seconds < 90) {
                return `${seconds} second${seconds === 1 ? "" : "s"}`;
            }
            const minutes = Math.ceil(seconds / 60);
            return minutes < 90 ? `${minutes} minutes` : `${Math.ceil(minutes / 60)} hours`;
        };
        return failed(question, `Too many questions — try again in ${describeWait(retryAfter)}.`);
    }

    const countries = await fetchCountryGDP();
    if (!countries.length) {
        return failed(question, "The GNP data is unavailable right now.");
    }

    const { systemInstruction, config } = buildPrompt(countries);

    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);

    return ai.models
        .generateContent({
            model: MODEL,
            contents: question,
            config: { ...config, systemInstruction, abortSignal: abort.signal },
        })
        .then((response): AskState => {
            // A truncated answer is worse than none: it reads as a confident, complete reply while cutting off
            // mid-number. Surface it as an error rather than letting a half-written figure reach the user.
            if (response.candidates?.[0]?.finishReason === FinishReason.MAX_TOKENS) {
                console.error("Gemini hit maxOutputTokens; answer discarded as truncated");
                return failed(question, "That answer was too long to finish — try a narrower question.");
            }

            const answer = response.text?.trim();
            return { status: "answered", question, answer: answer || "No data" };
        })
        .catch((error: unknown) => {
            if (abort.signal.aborted) {
                console.error(`Gemini request exceeded ${REQUEST_TIMEOUT_MS}ms`);
                return failed(question, "The AI service is taking too long — try again in a moment.");
            }
            if (error instanceof ApiError) {
                console.error(`Gemini request failed (${error.status}):`, error.message);
                // A rejected key comes back as 400 API_KEY_INVALID, not 401 — treat it as a config problem, not an outage.
                if (error.status === 401 || error.status === 403 || error.message.includes("API_KEY_INVALID")) {
                    return failed(question, "The AI service is not configured.");
                }
                if (error.status === 429) {
                    return failed(question, "Too many questions right now — try again in a moment.");
                }
                return failed(question, "The AI service is unavailable right now.");
            }
            // Rethrowing here would reach the client as an opaque digest and trip the error boundary, taking the
            // whole page down over one failed question — log it in full instead so nothing is silently swallowed.
            console.error("Unexpected failure while asking Gemini:", error);
            return failed(question, "The AI service is unavailable right now.");
        })
        .finally(() => {
            clearTimeout(timeout);
        });
}
