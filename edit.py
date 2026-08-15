import re

with open('src/components/UserAccessManager.tsx', 'r') as f:
    content = f.read()

table_virtuoso = """
      <div className="overflow-x-auto -mx-8 px-8 flex-1" style={{ minHeight: '600px' }}>
        <TableVirtuoso
          style={{ height: '650px', width: '100%', minWidth: '900px' }}
          data={filteredUsers}
          components={{
            Table: ({ style, ...props }) => <table {...props} style={{ ...style, width: '100%', borderCollapse: 'collapse', textAlign: 'left' }} />,
            TableHead: React.forwardRef((props, ref) => <thead {...props} ref={ref} />),
            TableRow: (props) => <tr {...props} className="border-b border-neutral-50 hover:bg-neutral-50 transition-colors group" />,
          }}
          fixedHeaderContent={() => (
            <tr className="border-b border-neutral-100 bg-white shadow-sm z-10 relative">
              <th className="py-4 font-bold text-xs uppercase tracking-widest text-neutral-400">Kullanıcı</th>
              <th className="py-4 px-2 font-bold text-xs uppercase tracking-widest text-neutral-400 text-center">
                <div className="flex flex-col items-center space-y-2">
                  <span>AI</span>
                  <button onClick={grantAiAccessToAllUsers} className="text-[9px] bg-neutral-100 hover:bg-neutral-900 hover:text-white px-2 py-1 rounded-md transition-colors" title="Tüm kullanıcılara AI aç">TÜMÜNE AÇ</button>
                </div>
              </th>
              <th className="py-4 px-2 font-bold text-xs uppercase tracking-widest text-neutral-400 text-center">
                <div className="flex flex-col items-center space-y-2">
                  <span>SESLİ AI</span>
                  <button onClick={grantLiveAudioToAllUsers} className="text-[9px] bg-neutral-100 hover:bg-neutral-900 hover:text-white px-2 py-1 rounded-md transition-colors" title="Tüm kullanıcılara Sesli AI aç">TÜMÜNE AÇ</button>
                </div>
              </th>
              <th className="py-4 px-2 font-bold text-xs uppercase tracking-widest text-neutral-400 text-center">
                <div className="flex flex-col items-center space-y-2">
                  <span>HİKAYE AI</span>
                  <button onClick={grantAiStoryToAllUsers} className="text-[9px] bg-neutral-100 hover:bg-neutral-900 hover:text-white px-2 py-1 rounded-md transition-colors" title="Tüm kullanıcılara Hikaye AI aç">TÜMÜNE AÇ</button>
                </div>
              </th>
              {courses.map(course => (
                <th key={course.id} className="py-4 px-4 font-bold text-xs uppercase tracking-widest text-neutral-400 text-center hidden lg:table-cell">
                  <div className="flex flex-col items-center space-y-2">
                    <span className="truncate max-w-[120px]">{course.title}</span>
                    <button 
                      onClick={() => grantCourseToAllUsers(course.id)}
                      className="text-[9px] bg-neutral-100 hover:bg-neutral-900 hover:text-white px-2 py-1 rounded-md transition-colors"
                      title="Tüm kullanıcılara bu dersi aç"
                    >
                      TÜMÜNE AÇ
                    </button>
                  </div>
                </th>
              ))}
              <th className="py-4 px-4 font-bold text-xs uppercase tracking-widest text-neutral-400 text-center">İşlemler</th>
            </tr>
          )}
          itemContent={(index, user) => (
            <>
                <td className="py-5 cursor-pointer" onClick={() => setSelectedUser(user)}>
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 bg-neutral-100 rounded-full flex items-center justify-center text-neutral-400 group-hover:bg-neutral-900 group-hover:text-white transition-colors">
                      {user.displayName.charAt(0)}
                    </div>
                    <div>
                      <p className="font-bold text-sm flex items-center">
                        {user.displayName}
                        {user.role === 'admin' && <Shield className="w-3 h-3 ml-1.5 text-primary" />}
                      </p>
                      <p className="text-xs text-neutral-400">{user.email}</p>
                    </div>
                  </div>
                </td>
                <td className="py-5 px-2 text-center">
                  {user.role === 'admin' ? (
                    <div className="inline-flex items-center justify-center w-8 h-8 bg-neutral-900 text-white rounded-lg" title="Yöneticiler her şeye erişebilir">
                      <Shield className="w-4 h-4" />
                    </div>
                  ) : (
                    <button 
                      onClick={() => toggleAiAccess(user)}
                      className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
                        user.hasAiAccess 
                          ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20' 
                          : 'bg-neutral-50 text-neutral-400 border border-neutral-100 hover:bg-neutral-100'
                      }`}
                      title={user.hasAiAccess ? "AI Erişimi Var" : "AI Erişimi Yok"}
                    >
                      <Sparkles className={`w-5 h-5 ${user.hasAiAccess ? 'animate-pulse' : ''}`} />
                    </button>
                  )}
                </td>
                <td className="py-5 px-2 text-center">
                  {user.role === 'admin' ? (
                    <div className="inline-flex items-center justify-center w-8 h-8 bg-neutral-900 text-white rounded-lg">
                      <Shield className="w-4 h-4" />
                    </div>
                  ) : (
                    <button 
                      onClick={() => toggleLiveAudioAccess(user)}
                      className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
                        user.hasLiveAudioAccess 
                          ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-500/20' 
                          : 'bg-neutral-50 text-neutral-400 border border-neutral-100 hover:bg-neutral-100'
                      }`}
                      title={user.hasLiveAudioAccess ? "Sesli Dialog Açık" : "Sesli Dialog Kapalı"}
                    >
                      <Mic className={`w-5 h-5 ${user.hasLiveAudioAccess ? 'animate-pulse' : ''}`} />
                    </button>
                  )}
                </td>
                <td className="py-5 px-2 text-center">
                  {user.role === 'admin' ? (
                    <div className="inline-flex items-center justify-center w-8 h-8 bg-neutral-900 text-white rounded-lg">
                      <Shield className="w-4 h-4" />
                    </div>
                  ) : (
                    <button 
                      onClick={() => toggleAiStoryAccess(user)}
                      className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
                        user.hasAiStoryAccess 
                          ? 'bg-amber-500 text-white shadow-lg shadow-amber-500/20' 
                          : 'bg-neutral-50 text-neutral-400 border border-neutral-100 hover:bg-neutral-100'
                      }`}
                      title={user.hasAiStoryAccess ? "AI Hikaye Açık" : "AI Hikaye Kapalı"}
                    >
                      <Puzzle className={`w-5 h-5 ${user.hasAiStoryAccess ? 'animate-bounce' : ''}`} />
                    </button>
                  )}
                </td>
                {courses.map(course => {
                  const hasExplicitAccess = accessData[user.uid]?.[course.id] || false;
                  const isAdmin = user.role === 'admin';
                  const isPublic = course.isPublic;

                  return (
                    <td key={course.id} className="py-5 px-4 text-center hidden lg:table-cell">
                      {isAdmin ? (
                        <div className="inline-flex items-center justify-center w-8 h-8 bg-neutral-900 text-white rounded-lg" title="Yöneticiler her şeye erişebilir">
                          <Shield className="w-4 h-4" />
                        </div>
                      ) : isPublic ? (
                        <div className="inline-flex items-center justify-center w-10 h-10 bg-emerald-500 text-white rounded-xl shadow-lg shadow-emerald-500/20" title="Bu ders herkese açık">
                          <CheckCircle className="w-5 h-5" />
                        </div>
                      ) : (
                        <button 
                          onClick={() => toggleAccess(user.uid, course.id, hasExplicitAccess)}
                          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
                            hasExplicitAccess 
                              ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20' 
                              : 'bg-rose-50 text-rose-400 border border-rose-100 hover:bg-rose-100'
                          }`}
                        >
                          {hasExplicitAccess ? <CheckCircle className="w-5 h-5" /> : <XCircle className="w-5 h-5" />}
                        </button>
                      )}
                    </td>
                  );
                })}
                <td className="py-5 px-4 text-center">
                  <div className="flex items-center justify-center space-x-2">
                    <button 
                      onClick={() => setSelectedUser(user)}
                      className="text-[10px] font-bold bg-neutral-100 text-neutral-600 hover:bg-neutral-900 hover:text-white px-3 py-2 rounded-xl transition-all flex items-center space-x-1"
                    >
                      <span>DERSLERİ YÖNET</span>
                      <ChevronRight className="w-3 h-3" />
                    </button>
                    {user.role !== 'admin' && (
                      <button 
                        onClick={() => grantAllCoursesToUser(user.uid)}
                        className="text-[10px] font-bold bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white px-3 py-2 rounded-xl transition-all"
                      >
                        TÜMÜNÜ AÇ
                      </button>
                    )}
                  </div>
                </td>
            </>
          )}
        />
      </div>"""

start_idx = content.find('<div className="overflow-x-auto -mx-8 px-8">')
end_idx = content.find('</table>\n      </div>', start_idx) + len('</table>\n      </div>')

new_content = content[:start_idx] + table_virtuoso + content[end_idx:]

with open('src/components/UserAccessManager.tsx', 'w') as f:
    f.write(new_content)
