"use client";
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return <div className="hero"><h1>Something went wrong</h1><p className="lead">Nothing was booked. Please try again.</p><div className="ctas"><button className="btn big" onClick={reset}>Try again</button></div></div>;
}
