FROM node:20-slim AS builder

WORKDIR /app

# Install build dependencies for C++ hardware-wallet bindings (incl. linux-headers for libusb)
RUN apt-get update && apt-get install -y python3 build-essential linux-libc-dev && rm -rf /var/lib/apt/lists/*

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install --legacy-peer-deps && npm cache clean --force

# Copy the rest of the application code
COPY . .
# Ensure public exists (Next.js expects it at runtime)
RUN mkdir -p /app/public

# Next.js bakes NEXT_PUBLIC_* at build time — all must be available during `next build`
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SOLANA_RPC
ARG NEXT_PUBLIC_SOLANA_CLUSTER
ARG NEXT_PUBLIC_CREATOR_MARKET_PROGRAM_ID
ARG NEXT_PUBLIC_TOKEN_FACTORY_PROGRAM_ID
ARG NEXT_PUBLIC_DIVIDEND_DISTRIBUTOR_PROGRAM_ID
ARG NEXT_PUBLIC_USDC_MINT
ARG NEXT_PUBLIC_PLATFORM_TREASURY_WALLET
ARG NEXT_PUBLIC_ADMIN_WALLET
ARG NEXT_PUBLIC_PRIVY_APP_ID

ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_SOLANA_RPC=$NEXT_PUBLIC_SOLANA_RPC
ENV NEXT_PUBLIC_SOLANA_CLUSTER=$NEXT_PUBLIC_SOLANA_CLUSTER
ENV NEXT_PUBLIC_CREATOR_MARKET_PROGRAM_ID=$NEXT_PUBLIC_CREATOR_MARKET_PROGRAM_ID
ENV NEXT_PUBLIC_TOKEN_FACTORY_PROGRAM_ID=$NEXT_PUBLIC_TOKEN_FACTORY_PROGRAM_ID
ENV NEXT_PUBLIC_DIVIDEND_DISTRIBUTOR_PROGRAM_ID=$NEXT_PUBLIC_DIVIDEND_DISTRIBUTOR_PROGRAM_ID
ENV NEXT_PUBLIC_USDC_MINT=$NEXT_PUBLIC_USDC_MINT
ENV NEXT_PUBLIC_PLATFORM_TREASURY_WALLET=$NEXT_PUBLIC_PLATFORM_TREASURY_WALLET
ENV NEXT_PUBLIC_ADMIN_WALLET=$NEXT_PUBLIC_ADMIN_WALLET
ENV NEXT_PUBLIC_PRIVY_APP_ID=$NEXT_PUBLIC_PRIVY_APP_ID

# Build Next.js
RUN npm run build

# Runner stage
FROM node:20-slim AS runner

WORKDIR /app

# Set environment variables for production
ENV NODE_ENV production

# Copy necessary files from builder
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/next.config.js ./
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules

# Expose the port
EXPOSE 3000

# Start the application
CMD ["npm", "start"]
