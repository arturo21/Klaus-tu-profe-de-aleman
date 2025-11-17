import React from 'react';
import { useState, useRef, useEffect, useCallback } from 'react';
import { LiveSession, Content } from "@google/genai";
import { generateResponse, generateSpeech, startPronunciationSession, createAudioBlob } from '../services/geminiService';
import { Message, ChatMessageRole } from '../types';
import MessageBubble from './MessageBubble';
import { decode, decodeAudioData } from '../utils/audioUtils';

const MIC_SAMPLE_RATE = 16000;
const TTS_SAMPLE_RATE = 24000;
type ChatMode = 'standard' | 'deep-dive' | 'local-info';

const TypingIndicator: React.FC = () => (
    <div className="flex items-center space-x-2 self-start my-2">
      <div className="w-8 h-8 bg-yellow-500 rounded-full flex items-center justify-center text-black font-bold text-sm shrink-0">K</div>
      <div className="bg-gray-700 p-4 rounded-2xl rounded-bl-none">
        <div className="flex space-x-1">
          <div className="w-2 h-2 bg-gray-400 rounded-full animate-pulse [animation-delay:-0.3s]"></div>
          <div className="w-2 h-2 bg-gray-400 rounded-full animate-pulse [animation-delay:-0.15s]"></div>
          <div className="w-2 h-2 bg-gray-400 rounded-full animate-pulse"></div>
        </div>
      </div>
    </div>
);

const ModeSelector: React.FC<{ selectedMode: ChatMode, onModeChange: (mode: ChatMode) => void }> = ({ selectedMode, onModeChange }) => {
    const modes: { id: ChatMode; label: string; icon: string, description: string }[] = [
        { id: 'standard', label: 'Estándar', icon: 'fa-comment-dots', description: 'Conversación normal y rápida.' },
        { id: 'deep-dive', label: 'Análisis Profundo', icon: 'fa-brain', description: 'Para preguntas complejas de gramática o etimología. Usa un modelo más potente.' },
        { id: 'local-info', label: 'Info Local', icon: 'fa-map-location-dot', description: 'Busca información actualizada en la web y mapas.' },
    ];

    return (
        <div className="flex justify-center items-center gap-2 p-2 bg-gray-900 rounded-md mb-2">
            {modes.map(mode => (
                <button
                    key={mode.id}
                    onClick={() => onModeChange(mode.id)}
                    className={`px-3 py-2 rounded-lg text-sm font-semibold transition-all duration-200 flex items-center gap-2 ${
                        selectedMode === mode.id ? 'bg-blue-600 text-white shadow-md' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                    }`}
                    title={mode.description}
                >
                    <i className={`fas ${mode.icon}`}></i>
                    <span>{mode.label}</span>
                </button>
            ))}
        </div>
    );
};


const Chat: React.FC = () => {
    const [messages, setMessages] = useState<Message[]>([]);
    const [currentInput, setCurrentInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [isRecording, setIsRecording] = useState(false);
    const [transcribedText, setTranscribedText] = useState('');
    const [wordToPractice, setWordToPractice] = useState('');
    const [mode, setMode] = useState<ChatMode>('standard');
    const [location, setLocation] = useState<{ latitude: number, longitude: number } | null>(null);
    const [locationError, setLocationError] = useState<string | null>(null);

    const liveSessionRef = useRef<LiveSession | null>(null);
    const audioContextRef = useRef<AudioContext | null>(null);
    const micStreamRef = useRef<MediaStream | null>(null);
    const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
    const mediaStreamSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
    
    const audioPlayerContextRef = useRef<AudioContext | null>(null);
    const currentAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);

    const chatContainerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setMessages([{
            id: 'initial-message',
            role: ChatMessageRole.MODEL,
            text: 'Hallo! Soy Klaus, tu profesor de alemán. ¿En qué te puedo ayudar hoy? Elige un modo de chat para empezar.',
            audioData: null
        }]);
    }, []);

    useEffect(() => {
        if (chatContainerRef.current) {
            chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
        }
    }, [messages]);

    const playAudio = useCallback(async (messageId: string) => {
        const message = messages.find(m => m.id === messageId);
        if (!message || !message.audioData) return;

        if (currentAudioSourceRef.current) {
            currentAudioSourceRef.current.stop();
            currentAudioSourceRef.current = null;
            setMessages(prev => prev.map(m => ({ ...m, isPlaying: false })));
            if (message.isPlaying) return;
        }

        if (!audioPlayerContextRef.current) {
            audioPlayerContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: TTS_SAMPLE_RATE });
        }
        const audioContext = audioPlayerContextRef.current;

        setMessages(prev => prev.map(m => m.id === messageId ? { ...m, isPlaying: true } : { ...m, isPlaying: false }));
        
        try {
            const audioBuffer = await decodeAudioData(decode(message.audioData), audioContext, TTS_SAMPLE_RATE, 1);
            const source = audioContext.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(audioContext.destination);
            source.start();
            currentAudioSourceRef.current = source;
            source.onended = () => {
                setMessages(prev => prev.map(m => m.id === messageId ? { ...m, isPlaying: false } : m));
                currentAudioSourceRef.current = null;
            };
        } catch (error) {
            console.error("Error playing audio:", error);
             setMessages(prev => prev.map(m => m.id === messageId ? { ...m, isPlaying: false } : m));
        }
    }, [messages]);
    
    const processAndSendMessage = async (messageText: string, role: ChatMessageRole = ChatMessageRole.USER) => {
        if (!messageText.trim()) return;
        
        setIsLoading(true);

        const newUserMessage: Message = { id: Date.now().toString(), role, text: messageText };
        setMessages(prev => [...prev, newUserMessage]);
        
        const chatHistory: Content[] = messages.map(msg => ({
            role: msg.role,
            parts: [{ text: msg.text }]
        }));

        try {
            const { text: modelText, sources } = await generateResponse(chatHistory, messageText, mode, location);
            
            const wordsToPronounce = modelText.match(/\*(.*?)\*/g);
            let audioData = null;
            if (wordsToPronounce && wordsToPronounce.length > 0) {
                const textToSpeak = wordsToPronounce[0].replace(/\*/g, '');
                setWordToPractice(textToSpeak);
                audioData = await generateSpeech(textToSpeak);
            }

            const newModelMessage: Message = { id: (Date.now() + 1).toString(), role: ChatMessageRole.MODEL, text: modelText, audioData, sources };
            setMessages(prev => [...prev, newModelMessage]);
        } catch (error) {
            console.error("Error sending message:", error);
            const errorMessage: Message = { id: (Date.now() + 1).toString(), role: ChatMessageRole.MODEL, text: "Lo siento, he tenido un problema. Inténtalo de nuevo." };
            setMessages(prev => [...prev, errorMessage]);
        } finally {
            setIsLoading(false);
        }
    };
    
    const handleSend = () => {
        processAndSendMessage(currentInput);
        setCurrentInput('');
    };
    
    const handleGetLocation = () => {
        setLocationError(null);
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    setLocation({
                        latitude: position.coords.latitude,
                        longitude: position.coords.longitude,
                    });
                },
                (error) => {
                    console.error("Error getting location:", error);
                    setLocationError("No se pudo obtener la ubicación. Asegúrate de haber dado permiso.");
                }
            );
        } else {
             setLocationError("La geolocalización no es compatible con tu navegador.");
        }
    };

    const startRecording = async () => {
        if (isRecording) return;
        
        if (!wordToPractice) {
            alert("Primero pide una palabra o frase en alemán para practicar.");
            return;
        }
        
        setTranscribedText('');
        setIsRecording(true);

        try {
            micStreamRef.current = await navigator.mediaDevices.getUserMedia({ audio: true });
            
            if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
                audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: MIC_SAMPLE_RATE });
            }
            const context = audioContextRef.current;
            
            liveSessionRef.current = await startPronunciationSession(
                (text) => setTranscribedText(prev => prev + text),
                (finalText) => setTranscribedText(finalText),
                (err) => console.error("Live session error:", err),
                () => console.log("Live session closed.")
            );

            mediaStreamSourceRef.current = context.createMediaStreamSource(micStreamRef.current);
            scriptProcessorRef.current = context.createScriptProcessor(4096, 1, 1);

            scriptProcessorRef.current.onaudioprocess = (audioProcessingEvent) => {
                const inputData = audioProcessingEvent.inputBuffer.getChannelData(0);
                const pcmBlob = createAudioBlob(inputData);
                liveSessionRef.current?.sendRealtimeInput({ media: pcmBlob });
            };
            
            mediaStreamSourceRef.current.connect(scriptProcessorRef.current);
            scriptProcessorRef.current.connect(context.destination);

        } catch (error) {
            console.error("Error starting recording:", error);
            setIsRecording(false);
        }
    };

    const stopRecording = () => {
        if (!isRecording) return;
        setIsRecording(false);

        if (scriptProcessorRef.current && mediaStreamSourceRef.current && audioContextRef.current) {
            mediaStreamSourceRef.current.disconnect();
            scriptProcessorRef.current.disconnect();
            scriptProcessorRef.current.onaudioprocess = null;
        }
        micStreamRef.current?.getTracks().forEach(track => track.stop());
        
        liveSessionRef.current?.close();

        setTimeout(() => {
            const prompt = `Por favor, evalúa mi pronunciación. Quería decir *${wordToPractice}* y lo que dije fue '${transcribedText || "..."}'.`;
            processAndSendMessage(prompt, ChatMessageRole.USER);
            setTranscribedText('');
        }, 500);
    };

    return (
        <div className="flex flex-col h-full bg-gray-900">
            <div ref={chatContainerRef} className="flex-1 p-4 overflow-y-auto">
                <div className="flex flex-col space-y-2">
                    {messages.map(msg => (
                        <MessageBubble key={msg.id} message={msg} onPlayAudio={playAudio} />
                    ))}
                    {isLoading && <TypingIndicator />}
                </div>
            </div>

            {isRecording && (
                <div className="p-4 border-t border-gray-700 bg-gray-800 text-center">
                    <p className="text-yellow-400 font-semibold mb-2">Practica la pronunciación de: "{wordToPractice}"</p>
                    <p className="text-gray-300 min-h-[1.5rem]">{transcribedText || "Escuchando..."}</p>
                </div>
            )}
            
            <div className="p-4 border-t border-gray-700 bg-gray-800">
                <ModeSelector selectedMode={mode} onModeChange={setMode} />
                {mode === 'local-info' && (
                    <div className="text-center mb-2">
                        {!location && (
                            <button onClick={handleGetLocation} className="text-sm text-blue-400 hover:underline">
                                <i className="fas fa-location-crosshairs mr-1"></i> Compartir ubicación para mejores resultados
                            </button>
                        )}
                        {location && <p className="text-sm text-green-400"><i className="fas fa-check-circle mr-1"></i> Ubicación compartida</p>}
                        {locationError && <p className="text-sm text-red-400">{locationError}</p>}
                    </div>
                )}
                <div className="flex items-center gap-4">
                    <input
                        type="text"
                        value={currentInput}
                        onChange={(e) => setCurrentInput(e.target.value)}
                        onKeyPress={(e) => e.key === 'Enter' && !isLoading && handleSend()}
                        placeholder="Escribe un mensaje..."
                        className="flex-1 bg-gray-700 rounded-full py-3 px-5 text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        disabled={isLoading || isRecording}
                    />
                     <button
                        onClick={isRecording ? stopRecording : startRecording}
                        className={`p-3 w-14 h-14 flex items-center justify-center rounded-full transition-all duration-300 ease-in-out text-white shadow-lg focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-800 ${
                            isRecording 
                            ? 'bg-red-600 animate-pulse' 
                            : (wordToPractice ? 'bg-green-600 hover:bg-green-500' : 'bg-gray-500 cursor-not-allowed')
                        }`}
                        disabled={!wordToPractice && !isRecording}
                        title={wordToPractice ? "Evaluar pronunciación" : "Primero pide una palabra en alemán para practicar"}
                    >
                        {isRecording ? <i className="fas fa-stop text-2xl"></i> : <i className="fas fa-microphone text-2xl"></i>}
                    </button>
                    <button
                        onClick={handleSend}
                        disabled={isLoading || !currentInput.trim()}
                        className="bg-blue-600 hover:bg-blue-500 disabled:bg-gray-500 disabled:cursor-not-allowed text-white rounded-full p-3 w-14 h-14 flex items-center justify-center transition-colors duration-200"
                    >
                       <i className="fas fa-paper-plane text-xl"></i>
                    </button>
                </div>
            </div>
        </div>
    );
};

export default Chat;