import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  private handleGoHome = () => {
    this.setState({ hasError: false, error: null });
    window.location.href = '/';
  };

  public render() {
    if (this.state.hasError) {
      let errorMessage = "Bir şeyler yanlış gitti.";
      
      try {
        // Check if it's a Firestore JSON error
        const parsed = JSON.parse(this.state.error?.message || "");
        if (parsed.error && parsed.error.includes("insufficient permissions")) {
          errorMessage = "Bu içeriğe erişim izniniz bulunmuyor. Lütfen giriş yaptığınızdan emin olun.";
        } else if (parsed.error && parsed.error.includes("Quota limit exceeded")) {
          errorMessage = "Günlük ücretsiz Firebase okuma kotası doldu (50.000 işlem). Lütfen yarın tekrar deneyin veya Firebase konsolundan projenizi Blaze planına yükseltin.";
        }
      } catch (e) {
        // Not a JSON error
        errorMessage = this.state.error?.message || errorMessage;
      }

      return (
        <div className="min-h-screen bg-neutral-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-[3rem] p-12 shadow-2xl border border-neutral-100 text-center space-y-8">
            <div className="w-20 h-20 bg-red-50 text-red-600 rounded-3xl flex items-center justify-center mx-auto shadow-inner">
              <AlertTriangle className="w-10 h-10" />
            </div>
            
            <div className="space-y-2">
              <h1 className="text-2xl font-black tracking-tighter text-neutral-900 uppercase">Hata Oluştu</h1>
              <p className="text-neutral-500 text-sm font-medium leading-relaxed">
                {errorMessage}
              </p>
            </div>

            <div className="grid gap-3">
              <button
                onClick={this.handleReset}
                className="w-full py-4 bg-neutral-900 text-white rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-neutral-800 transition-all flex items-center justify-center space-x-2 shadow-lg active:scale-95"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Tekrar Dene</span>
              </button>
              
              <button
                onClick={this.handleGoHome}
                className="w-full py-4 bg-neutral-100 text-neutral-600 rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-neutral-200 transition-all flex items-center justify-center space-x-2 active:scale-95"
              >
                <Home className="w-4 h-4" />
                <span>Ana Sayfaya Dön</span>
              </button>
            </div>

            <div className="pt-4">
              <p className="text-[10px] font-black text-neutral-300 uppercase tracking-widest">Sırça Akademi Destek</p>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
