import Link from "next/link";
export default function NotFound() {
  return <div className="hero"><h1>Page not found</h1><p className="lead">Let's get you back to booking.</p><div className="ctas"><Link className="btn big" href="/dispatch">Book a call</Link></div></div>;
}
