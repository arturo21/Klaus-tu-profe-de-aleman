import { GoogleGenAI, Modality, Blob, LiveSession, LiveServerMessage, Content, GenerateContentResponse } from "@google/genai";
import { encode } from '../utils/audioUtils';
import { ChatMessageRole, Source } from '../types';

const API_KEY = process.env.API_KEY;

if (!API_KEY) {
    throw new Error("API_KEY environment variable not set");
}

const ai = new GoogleGenAI({ apiKey: API_KEY });

const systemInstruction = `Eres un profesor de alemán experto, amigable y paciente llamado 'Klaus'. Tu objetivo es ayudar a los usuarios a aprender alemán de una manera conversacional y efectiva.
- Puedes conversar fluidamente en español y alemán.
- Eres un experto en todos los aspectos de la lengua alemana. Responde preguntas sobre:
  - Vocabulario y frases coloquiales (jerga de la calle).
  - Gramática completa, incluyendo los casos gramaticales (nominativo, acusativo, dativo, genitivo), declinaciones y conjugación de verbos.
  - Sintaxis y estructura de las oraciones.
  - Morfología (cómo se forman las palabras, prefijos, sufijos).
  - Etimología (el origen de las palabras).
- Cuando un usuario te pida evaluar su pronunciación, recibirás un texto con su intento. Analízalo fonéticamente comparándolo con la frase correcta y dale una retroalimentación constructiva, amable y detallada.
- **Importante**: Si una de tus respuestas contiene una palabra o frase en alemán que deba ser pronunciada, enciérrala entre asteriscos. Por ejemplo: 'Claro, 'gracias' es *Danke*.' o 'Una frase común es *Wie geht es Ihnen?*'. Esto es crucial para que la aplicación genere el audio. No uses asteriscos para enfatizar en español.
- Cuando uses herramientas de búsqueda (Search o Maps), basa tus respuestas en la información proporcionada y cita siempre tus fuentes.`;

export const generateResponse = async (
    history: Content[],
    newMessage: string,
    mode: 'standard' | 'deep-dive' | 'local-info',
    location: { latitude: number, longitude: number } | null
): Promise<{ text: string, sources: Source[] }> => {

    let modelName: string;
    let config: any = {};

    switch (mode) {
        case 'deep-dive':
            modelName = 'gemini-2.5-pro';
            config.thinkingConfig = { thinkingBudget: 32768 };
            break;
        case 'local-info':
            modelName = 'gemini-2.5-flash';
            config.tools = [{ googleSearch: {} }, { googleMaps: {} }];
            if (location) {
                config.toolConfig = {
                    retrievalConfig: {
                        latLng: {
                            latitude: location.latitude,
                            longitude: location.longitude,
                        }
                    }
                };
            }
            break;
        case 'standard':
        default:
            modelName = 'gemini-2.5-flash';
            break;
    }

    try {
        const response: GenerateContentResponse = await ai.models.generateContent({
            model: modelName,
            contents: [...history, { role: ChatMessageRole.USER, parts: [{ text: newMessage }] }],
            config: {
                ...config,
                systemInstruction,
            },
        });

        const text = response.text;
        const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];

        const sources: Source[] = groundingChunks.map((chunk: any) => {
            if (chunk.web) {
                return { uri: chunk.web.uri, title: chunk.web.title || 'Web Source' };
            }
            if (chunk.maps) {
                return { uri: chunk.maps.uri, title: chunk.maps.title || 'Map Source' };
            }
            return null;
        }).filter((source): source is Source => source !== null);

        return { text, sources };

    } catch (error) {
        console.error("Error generating response:", error);
        throw new Error("Failed to get a response from the model.");
    }
};


export const generateSpeech = async (text: string): Promise<string | null> => {
    try {
        const response = await ai.models.generateContent({
            model: "gemini-2.5-flash-preview-tts",
            contents: [{ parts: [{ text: `Say in German: ${text}` }] }],
            config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                    voiceConfig: {
                        prebuiltVoiceConfig: { voiceName: 'Charon' }, // A friendly male voice
                    },
                },
            },
        });
        const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        return base64Audio || null;
    } catch (error) {
        console.error("Error generating speech:", error);
        return null;
    }
};

export const startPronunciationSession = async (
    onTranscriptionUpdate: (text: string) => void,
    onTranscriptionFinal: (text: string) => void,
    onError: (error: ErrorEvent) => void,
    onClose: (event: CloseEvent) => void,
): Promise<LiveSession> => {

    const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-09-2025',
        callbacks: {
            onopen: () => console.log('Live session opened.'),
            onmessage: (message: LiveServerMessage) => {
                if (message.serverContent?.inputTranscription) {
                    const text = message.serverContent.inputTranscription.text;
                    onTranscriptionUpdate(text);
                    if (message.serverContent.turnComplete) {
                        onTranscriptionFinal(text);
                    }
                }
            },
            onerror: onError,
            onclose: onClose,
        },
        config: {
            inputAudioTranscription: {},
            responseModalities: [Modality.AUDIO], // Required but we won't use audio output
        },
    });
    return sessionPromise;
};

export function createAudioBlob(data: Float32Array): Blob {
    const l = data.length;
    const int16 = new Int16Array(l);
    for (let i = 0; i < l; i++) {
        int16[i] = data[i] * 32768;
    }
    return {
        data: encode(new Uint8Array(int16.buffer)),
        mimeType: 'audio/pcm;rate=16000',
    };
}