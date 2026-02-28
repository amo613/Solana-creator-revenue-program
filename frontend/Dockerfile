FROM node:20-slim AS builder

WORKDIR /app

# Install build dependencies for C++ hardware-wallet bindings (incl. linux-headers for libusb)
RUN apt-get update && apt-get install -y python3 build-essential linux-libc-dev && rm -rf /var/lib/apt/lists/*

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install && npm cache clean --force

# Copy the rest of the application code
COPY . .
# Ensure public exists (Next.js expects it at runtime)
RUN mkdir -p /app/public

# Next.js bakes NEXT_PUBLIC_* at build time; pass API URL so production frontend calls the real backend
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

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
