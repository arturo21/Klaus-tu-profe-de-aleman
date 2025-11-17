import React from 'react';
import { Message, ChatMessageRole, Source } from '../types';

interface MessageBubbleProps {
  message: Message;
  onPlayAudio: (messageId: string) => void;
}

const PlayIcon: React.FC<{ isPlaying: boolean }> = ({ isPlaying }) => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className={`w-6 h-6 ${isPlaying ? 'animate-pulse' : ''}`}>
        {isPlaying ? (
            <path fillRule="evenodd" d="M2.25 12c0-5.385 4.365-9.75 9.75-9.75s9.75 4.365 9.75 9.75-4.365 9.75-9.75 9.75S2.25 17.385 2.25 12ZM9 8.25a.75.75 0 0 0-1.5 0v7.5a.75.75 0 0 0 1.5 0v-7.5Zm6 0a.75.75 0 0 0-1.5 0v7.5a.75.75 0 0 0 1.5 0v-7.5Z" clipRule="evenodd" />
        ) : (
            <path fillRule="evenodd" d="M2.25 12c0-5.385 4.365-9.75 9.75-9.75s9.75 4.365 9.75 9.75-4.365 9.75-9.75 9.75S2.25 17.385 2.25 12Zm14.024-.983a1.125 1.125 0 0 1 0 1.966l-5.603 3.113A1.125 1.125 0 0 1 9 15.113V8.887c0-.857.921-1.4 1.671-.983l5.603 3.113Z" clipRule="evenodd" />
        )}
    </svg>
);

const SourceLink: React.FC<{ source: Source }> = ({ source }) => (
    <a
        href={source.uri}
        target="_blank"
        rel="noopener noreferrer"
        className="block text-xs text-blue-300 hover:underline truncate"
        title={source.title}
    >
        <i className="fas fa-link mr-1"></i>
        {source.title}
    </a>
);


const MessageBubble: React.FC<MessageBubbleProps> = ({ message, onPlayAudio }) => {
  const isUser = message.role === ChatMessageRole.USER;
  const bubbleClasses = isUser
    ? 'bg-blue-600 self-end rounded-br-none'
    : 'bg-gray-700 self-start rounded-bl-none';
  
  const parts = message.text.split(/(\*.*?\*)/g).filter(part => part);

  return (
    <div className={`flex items-start gap-3 my-2 ${isUser ? 'justify-end' : 'justify-start'}`}>
      {!isUser && <div className="w-8 h-8 bg-yellow-500 rounded-full flex items-center justify-center text-black font-bold text-sm shrink-0 mt-1">K</div>}
      <div
        className={`max-w-xs md:max-w-md lg:max-w-2xl p-4 rounded-2xl text-white shadow-lg ${bubbleClasses}`}
      >
        <p className="whitespace-pre-wrap">
            {parts.map((part, index) => {
                if (part.startsWith('*') && part.endsWith('*')) {
                    return <strong key={index} className="text-yellow-300 font-bold">{part.slice(1, -1)}</strong>;
                }
                return <span key={index}>{part}</span>;
            })}
        </p>
        {message.audioData && (
          <button
            onClick={() => onPlayAudio(message.id)}
            className="mt-3 text-yellow-300 hover:text-yellow-200 transition-colors duration-200 flex items-center gap-2 bg-gray-800/50 px-3 py-1 rounded-full"
            aria-label="Play audio"
          >
            <PlayIcon isPlaying={!!message.isPlaying} />
            <span>Escuchar</span>
          </button>
        )}
        {message.sources && message.sources.length > 0 && (
            <div className="mt-3 pt-2 border-t border-gray-600">
                <h4 className="text-xs font-semibold text-gray-400 mb-1">Fuentes:</h4>
                <div className="space-y-1">
                    {message.sources.map((source, index) => (
                        <SourceLink key={index} source={source} />
                    ))}
                </div>
            </div>
        )}
      </div>
      {isUser && <div className="w-8 h-8 bg-blue-600 rounded-full flex items-center justify-center text-white font-bold text-sm shrink-0 mt-1">
        <i className="fas fa-user"></i>
      </div>}
    </div>
  );
};

export default MessageBubble;