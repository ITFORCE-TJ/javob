import { redirect } from 'next/navigation';

export default function Home() {
  // proxy.ts sends signed-out visitors to /login first.
  redirect('/inbox');
}
