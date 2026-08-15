import React, { createContext, useContext, useState, useEffect } from 'react';

export interface ThemeConfig {
  id: string;
  name: string;
  class: string;
  headerClass?: string;
  activeBgClass?: string;
  activeTextClass?: string;
  subColor: string;
  textColor: string;
  border?: string;
  shadow?: string;
  text?: string;
}

export const THEMES: ThemeConfig[] = [
  { id: 'red', name: 'Kırmızı', class: 'bg-red-600', subColor: 'bg-red-50', textColor: 'text-white' },
  { id: 'blue', name: 'Mavi', class: 'bg-blue-600', subColor: 'bg-blue-50', textColor: 'text-white' },
  { id: 'green', name: 'Yeşil', class: 'bg-emerald-600', subColor: 'bg-emerald-50', textColor: 'text-white' },
  { id: 'purple', name: 'Mor', class: 'bg-purple-600', subColor: 'bg-purple-50', textColor: 'text-white' },
  { id: 'black', name: 'Siyah', class: 'bg-neutral-900', subColor: 'bg-neutral-100', textColor: 'text-white' },
  { id: 'orange', name: 'Turuncu', class: 'bg-orange-600', subColor: 'bg-orange-50', textColor: 'text-white' },
  { id: 'navy', name: 'Lacivert', class: 'bg-indigo-900', subColor: 'bg-indigo-50', textColor: 'text-white' },
  // Teams
  { 
    id: 'gs', 
    name: 'Galatasaray', 
    class: 'bg-red-700', 
    headerClass: 'bg-yellow-400', 
    activeBgClass: 'bg-yellow-400', 
    activeTextClass: 'text-red-900',
    subColor: 'bg-red-100', 
    textColor: 'text-yellow-400' 
  },
  { id: 'fb', name: 'Fenerbahçe', class: 'bg-[#002d72]', subColor: 'bg-[#fedd00]', textColor: 'text-[#fedd00]' },
  { id: 'bjk', name: 'Beşiktaş', class: 'bg-neutral-900', subColor: 'bg-white', textColor: 'text-white' },
  { id: 'ts', name: 'Trabzonspor', class: 'bg-[#7D0022]', subColor: 'bg-[#60A5FA]', textColor: 'text-sky-300' },
];

interface ThemeContextType {
  theme: {
    id: string;
    bg: string;
    subColor: string;
    textColor: string;
    text: string;
    border: string;
    shadow: string;
    headerBg: string;
    activeBg: string;
    activeText: string;
  };
  currentThemeId: string;
  setThemeById: (id: string) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [currentThemeId, setCurrentThemeId] = useState(() => {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem('globalSircaTheme') || 'blue';
    }
    return 'blue';
  });

  const currentConfig = THEMES.find(t => t.id === currentThemeId) || THEMES[0];

  const theme = {
    id: currentConfig.id,
    bg: currentConfig.class,
    subColor: currentConfig.subColor,
    textColor: currentConfig.textColor,
    text: currentConfig.class.replace('bg-', 'text-'),
    border: currentConfig.class.replace('bg-', 'border-'),
    shadow: currentConfig.class.replace('bg-', 'shadow-').replace('600', '200').replace('900', '400') + '/20',
    headerBg: currentConfig.headerClass || currentConfig.class,
    activeBg: currentConfig.activeBgClass || currentConfig.class,
    activeText: currentConfig.activeTextClass || 'text-white'
  };

  const setThemeById = (id: string) => {
    setCurrentThemeId(id);
    localStorage.setItem('globalSircaTheme', id);
  };

  return (
    <ThemeContext.Provider value={{ theme, currentThemeId, setThemeById }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
