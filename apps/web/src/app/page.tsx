import { redirect } from 'next/navigation';

export default function Home() {
  // Week 1: send signed-out users to /login instead.
  redirect('/inbox');
}
