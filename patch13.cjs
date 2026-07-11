const fs = require('fs');
let code = fs.readFileSync('src/components/Navbar.tsx', 'utf8');

const target = `                        /* Fallback Status (No direct prompt available) */
                        <div className="space-y-4 text-center">
                          <div className="flex flex-col items-center justify-center py-4 px-2 space-y-3 bg-neutral-50 rounded-2xl border border-neutral-100">
                            <div className="w-12 h-12 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center mb-1">
                              <Download className="w-6 h-6" />
                            </div>
                            <div className="text-xs font-black text-neutral-800 tracking-wider">YEREL KURULUM ADIMLARI</div>
                            <p className="text-[11px] text-neutral-500 font-bold max-w-[280px] mx-auto leading-normal">
                              Cihazınız otomatik yüklemeyi kısıtlıyor olabilir. Sırça Akademi'yi telefonunuza güvenli bir şekilde kurmak için aşağıdaki yönergeyi takip edin:
                            </p>
                          </div>`;

const replacement = `                        /* Fallback Status (No direct prompt available) */
                        <div className="space-y-4 text-center">
                          <div className="flex flex-col items-center justify-center py-4 px-2 space-y-3 bg-neutral-50 rounded-2xl border border-neutral-100">
                            <div className="w-12 h-12 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center mb-1">
                              <Download className="w-6 h-6" />
                            </div>
                            <div className="text-xs font-black text-neutral-800 tracking-wider">
                              YÜKLEME DURUMU
                            </div>
                            <p className="text-[11px] text-neutral-500 font-bold max-w-[280px] mx-auto leading-normal">
                              Tarayıcınız şu anda otomatik kurulum penceresini göstermiyor. Uygulama telefonunuzda zaten yüklü olabilir veya tarayıcınız bu özelliği desteklemiyor olabilir.
                            </p>
                          </div>`;

code = code.replace(target, replacement);
fs.writeFileSync('src/components/Navbar.tsx', code);
