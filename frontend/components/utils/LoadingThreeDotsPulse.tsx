"use client";

import { motion, type Variants } from "motion/react";

const dotVariants: Variants = {
  pulse: {
    scale: [1, 1.5, 1],
    transition: {
      duration: 1.2,
      repeat: Infinity,
      ease: "easeInOut",
    },
  },
};

export default function LoadingThreeDotsPulse() {
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <motion.div
        role="status"
        aria-label="Loading"
        animate="pulse"
        transition={{ staggerChildren: 0.2, staggerDirection: -1 }}
        className="flex items-center justify-center gap-4 shrink-0"
      >
        <motion.div
          className="w-3 h-3 rounded-full bg-primary-400 will-change-transform origin-center"
          variants={dotVariants}
        />
        <motion.div
          className="w-3 h-3 rounded-full bg-primary-400 will-change-transform origin-center"
          variants={dotVariants}
        />
        <motion.div
          className="w-3 h-3 rounded-full bg-primary-400 will-change-transform origin-center"
          variants={dotVariants}
        />
      </motion.div>
    </div>
  );
}
