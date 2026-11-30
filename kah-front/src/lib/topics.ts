export type TopicKey =
  | 'all'
  | 'text_display'
  | 'input_widgets'
  | 'data_charts'
  | 'layout'
  | 'rerun_model';

export interface TopicMeta {
  id: TopicKey;
  label: string;
  color: string;
  bgTint: string;
  borderTint: string;
}

export const TOPICS: TopicMeta[] = [
  {
    id: 'all',
    label: 'Барлық тақырыптар',
    color: '#FF5E1A',
    bgTint: 'bg-[#FF5E1A]/15 text-[#FF7A40]',
    borderTint: 'border-[#FF5E1A]/40',
  },
  {
    id: 'text_display',
    label: 'Мәтін мен тақырыптар',
    color: '#38BDF8',
    bgTint: 'bg-sky-500/15 text-sky-300',
    borderTint: 'border-sky-400/35',
  },
  {
    id: 'input_widgets',
    label: 'Дерек енгізу виджеттері',
    color: '#FF5E1A',
    bgTint: 'bg-[#FF5E1A]/15 text-[#FF8047]',
    borderTint: 'border-[#FF5E1A]/35',
  },
  {
    id: 'data_charts',
    label: 'Деректер, кестелер мен графиктер',
    color: '#00E676',
    bgTint: 'bg-[#00E676]/15 text-[#00E676]',
    borderTint: 'border-[#00E676]/35',
  },
  {
    id: 'layout',
    label: 'Интерфейсті орналастыру',
    color: '#FFB800',
    bgTint: 'bg-[#FFB800]/15 text-[#FFB800]',
    borderTint: 'border-[#FFB800]/35',
  },
  {
    id: 'rerun_model',
    label: 'Скрипттің қайта орындалу моделі',
    color: '#F43F5E',
    bgTint: 'bg-rose-500/15 text-rose-400',
    borderTint: 'border-rose-400/35',
  },
];

export const TOPIC_LABELS: Record<string, string> = Object.fromEntries(
  TOPICS.map((t) => [t.id, t.label])
);

export function getTopicLabel(topic: string): string {
  return TOPIC_LABELS[topic] ?? topic;
}
