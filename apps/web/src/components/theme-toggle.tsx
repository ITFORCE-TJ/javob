'use client';

import { Button } from '@/components/ui/button';
import { icons } from '@/components/icons';

export function ThemeToggle() {
  function toggle() {
    const dark = document.documentElement.classList.toggle('dark');
    try {
      localStorage.setItem('javob-theme', dark ? 'dark' : 'light');
    } catch {
      // Private mode: the theme just won't persist.
    }
  }
  return (
    <Button icon aria-label="Сменить тему" onClick={toggle}>
      {icons.moon}
    </Button>
  );
}
