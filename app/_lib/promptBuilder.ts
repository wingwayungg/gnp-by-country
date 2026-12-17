import { ThinkingLevel } from "@google/genai";
import { DATA_YEAR } from "@lib/countryData";
import { CountryType } from "@type/countryType";

// Not a "use server" module, so the eval harness can import exactly what the action sends to Gemini.

export const DEFAULT_MODEL = "gemini-3.5-flash-lite"; // Flash-Lite is the quickest to first token; the larger Flash models spend longer reasoning before they answer

const buildSystemInstruction = (dataset: string) => `You answer questions about one fixed dataset: GNP per person employed by country, in USD, for the year ${DATA_YEAR} only (World Bank indicator SL.GDP.PCAP.EM.KD). The full dataset is listed at the end of this prompt.

Rules:
- Answer only from the dataset. Never use outside knowledge and never estimate a missing value.
- If the question is not about this dataset — anything other than GNP per person employed for the countries listed — reply with exactly: Irrelevant
- If the question is about GNP per person employed but the dataset cannot answer it (another year, or a country that is not listed), reply with exactly: No data
- When asked for a single country's figure, reply with just the number, grouped with commas — e.g. a value of 123456 is written 123,456
- For rankings or comparisons, reply with a short list or one sentence. Never more than about 40 words.
- Never explain your reasoning and never add caveats.

Dataset (country: GNP per person employed, USD, ${DATA_YEAR}), ordered from highest to lowest:
${dataset}`;

export function buildPrompt(countries: readonly CountryType[]) {
    // Sorted by value so ranking questions ("top 5", "lowest 3") are answered by reading consecutive lines rather than
    // by sorting 176 numbers in-model, which it does unreliably. toSorted keeps the shared cached array untouched, and the
    // order stays deterministic, so the instruction is still byte-identical between requests for Gemini's implicit caching.
    const dataset = countries
        .toSorted((a, b) => b.value - a.value)
        .map((country) => `${country.country.value}: ${country.value}`)
        .join("\n");

    return {
        systemInstruction: buildSystemInstruction(dataset),
        config: {
            temperature: 0, // a lookup, not a creative answer
            maxOutputTokens: 512,
            // Thinking tokens are drawn from maxOutputTokens, so LOW spends ~250 of them reasoning and the
            // answer itself gets cut off mid-number (finishReason MAX_TOKENS). The dataset is pre-sorted by
            // value, so ranking answers are a read rather than a sort and need no reasoning budget.
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
    };
}
