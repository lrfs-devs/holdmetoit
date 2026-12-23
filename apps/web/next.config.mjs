function supabaseImagePatterns() {
   const patterns = [
      {
         protocol: "https",
         hostname: "*.supabase.co",
         pathname: "/**",
      },
      {
         protocol: "https",
         hostname: "*.supabase.in",
         pathname: "/**",
      },
      {
         protocol: "https",
         hostname: "*.supabase.net",
         pathname: "/**",
      },
   ];

   const raw = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
   if (!raw) return patterns;
   try {
      const { protocol, hostname } = new URL(raw);
      if (!patterns.some((p) => p.hostname === hostname)) {
         patterns.push({
            protocol: protocol.replace(":", ""),
            hostname,
            pathname: "/storage/v1/object/public/**",
         });
      }
      return patterns;
   } catch {
      return patterns;
   }
}

const SECURITY_HEADERS = [
   {
      key: "X-Frame-Options",
      value: "DENY",
   },
   {
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains; preload",
   },
   {
      key: "X-Content-Type-Options",
      value: "nosniff",
   },
   {
      key: "Referrer-Policy",
      value: "strict-origin-when-cross-origin",
   },
   {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
   },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
   reactStrictMode: true,
   // Keep E2E development output separate from a running `next dev` server.
   distDir: process.env.NEXT_DIST_DIR || ".next",
   // Playwright reaches the E2E dev server through 127.0.0.1.
   allowedDevOrigins: ["127.0.0.1", "localhost"],
   // Keep the E2E screenshots free of the Next dev-tools overlay.
   ...(process.env.NEXT_DIST_DIR ? { devIndicators: false } : {}),
   // discord.js ships undici/ws-backed runtime code; keep it out of the
   // server bundle and resolve it from node_modules instead.
   serverExternalPackages: ["@holdmetoit/discord", "discord.js"],
   // Ship the changelog source with serverless routes so RootLayout and /changelog
   // can resolve changelog entries and revisions at runtime.
   outputFileTracingIncludes: {
      "/**": ["../../CHANGELOG.md"],
   },
   experimental: {
      serverActions: {
         // 3 MB punishment image + multipart overhead (Vercel caps requests at 4.5 MB).
         bodySizeLimit: "4mb",
      },
   },
   /**
    * Applies baseline HTTP security response headers across all routes.
    */
   async headers() {
      return [
         {
            source: "/(.*)",
            headers: SECURITY_HEADERS,
         },
      ];
   },
   /**
    * Returns permanent mappings from legacy URLs to the current application routes.
    */
   async redirects() {
      return [
         {
            source: "/dashboard",
            destination: "/",
            permanent: true,
         },
         {
            source: "/challenge",
            destination: "/challenges",
            permanent: true,
         },
         {
            source: "/challenges/new",
            destination: "/admin/challenges/new",
            permanent: true,
         },
         {
            source: "/challenges/:id/:path*",
            destination: "/challenge/:id/:path*",
            permanent: true,
         },
         {
            source: "/challenges/:id",
            destination: "/challenge/:id",
            permanent: true,
         },
         {
            source: "/pokedex",
            destination: "/pokemon",
            permanent: true,
         },
         {
            source: "/pokedex/:path*",
            destination: "/pokemon/:path*",
            permanent: true,
         },
         {
            source: "/leaderboards",
            destination: "/leaderboard",
            permanent: true,
         },
         {
            source: "/wallets",
            destination: "/wallet",
            permanent: true,
         },
         {
            source: "/pokemons",
            destination: "/pokemon",
            permanent: true,
         },
         {
            source: "/changelogs",
            destination: "/changelog",
            permanent: true,
         },
         {
            source: "/preferences",
            destination: "/profile?tab=settings",
            permanent: true,
         },
      ];
   },
   images: {
      remotePatterns: [
         {
            protocol: "https",
            hostname: "cdn.discordapp.com",
            pathname: "/**",
         },
         {
            protocol: "https",
            hostname: "images.unsplash.com",
            pathname: "/**",
         },
         {
            protocol: "https",
            hostname: "raw.githubusercontent.com",
            pathname: "/**",
         },
         ...supabaseImagePatterns(),
      ],
   },
};

export default nextConfig;
