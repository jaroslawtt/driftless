import { type FC } from "react";

const SignInAside: FC = () => {
  return (
    <div className="flex flex-1 flex-col justify-end">
      <blockquote>
        <p className="mb-4 font-serif text-[22px] leading-[1.5]">
          &ldquo;A mind needs books as a sword needs a whetstone, if it is to
          keep its edge.&rdquo;
        </p>
        <footer className="text-[13px] text-muted-foreground">
          Tyrion Lannister &middot; A Game of Thrones
        </footer>
      </blockquote>
    </div>
  );
};

export { SignInAside };
