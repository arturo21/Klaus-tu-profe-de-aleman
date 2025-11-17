export enum ChatMessageRole {
  USER = 'user',
  MODEL = 'model',
}

export interface Source {
  uri: string;
  title: string;
}

export interface Message {
  id: string;
  role: ChatMessageRole;
  text: string;
  audioData?: string;
  isPlaying?: boolean;
  sources?: Source[];
}