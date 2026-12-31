import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'Se produjo un error inesperado en la interfaz.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught:', error.message, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-[#F7F7F5] p-6 text-[#141413] dark:bg-[#0E0F12] dark:text-[#F2F3F5]">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-[#E5E5E0] bg-white p-6 shadow-sm dark:border-[#262930] dark:bg-[#16181D]">
            <div className="flex items-center gap-2.5 text-[#B91C1C] dark:text-[#F87171]">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h1 className="text-base font-semibold">Ocurrió un problema al mostrar Nexus</h1>
            </div>
            <p className="text-xs leading-relaxed text-[#5A5A55] dark:text-[#9CA1AD]">
              Tus datos locales y en la nube están seguros. Puedes recargar para continuar donde lo dejaste.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#1E40AF] px-4 text-xs font-medium text-white hover:bg-[#1E3A8A] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Recargar aplicación</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
