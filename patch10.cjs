const fs = require('fs');
let code = fs.readFileSync('src/components/Navbar.tsx', 'utf8');

const target = `                <div className="mt-5 border-t border-neutral-100/80 pt-5">
                  {/* Case 1: Inside iframe (AI Studio preview panel) */}
                  {isIframe ? (
                    <div className="space-y-4">
                      <div className="p-4 bg-orange-50 border border-orange-100 rounded-2xl text-xs font-bold text-orange-900 leading-relaxed text-left">
                        ⚠️ <b>ÖNİZLEME PENCERESİ KISITLAMASI:</b> Şu an Google AI Studio geliştirici panelindesiniz. Tarayıcı güvenlik kuralları nedeniyle önizleme pencerelerinde doğrudan uygulama kurulumu engellenmektedir.
                      </div>
                      <p className="text-[11px] text-neutral-500 font-bold leading-normal">
                        Uygulamayı orijinal kalitesi ve gerçek uygulama simgesiyle telefonunuza indirmek için lütfen aşağıdaki butona tıklayarak yeni sekmede açın.
                      </p>
                      <a
                        href={systemUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-4 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-black text-xs uppercase tracking-widest transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Download className="w-4 h-4 animate-bounce" /> YENİ SEKMEDE AÇ VE YÜKLE
                      </a>
                    </div>
                  ) : (`;

const replacement = `                <div className="mt-5 border-t border-neutral-100/80 pt-5">
                  {/* Case 1: Inside iframe (AI Studio preview panel) */}
                  {isIframe ? (
                    <div className="space-y-4">
                      <p className="text-[11px] text-neutral-500 font-bold leading-normal">
                        Cihazınız uygulamanın yerel olarak kurulmasını destekliyor. Yükleme işlemine başlamak ve ana ekrana eklemek için aşağıdaki butona dokunun.
                      </p>
                      <button
                        onClick={() => {
                          const installUrl = new URL(systemUrl);
                          installUrl.searchParams.set('autoInstall', '1');
                          window.open(installUrl.toString(), '_blank', 'noopener,noreferrer');
                          setShowInstallModal(false);
                        }}
                        className="w-full py-4 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-black text-sm uppercase tracking-widest transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Download className="w-5 h-5 animate-bounce" /> YÜKLE
                      </button>
                    </div>
                  ) : (`;

code = code.replace(target, replacement);
fs.writeFileSync('src/components/Navbar.tsx', code);
