import { MessageCircle } from 'lucide-react';
import { buildWhatsAppLink } from '@/utils/formatters';

interface WhatsAppButtonProps {
  phone: string;
  message: string;
  label: string;
  className?: string;
}

export function WhatsAppButton({ phone, message, label, className = '' }: WhatsAppButtonProps) {
  const href = buildWhatsAppLink(phone, message);
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`touch-target inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 ${className}`}
    >
      <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </a>
  );
}
