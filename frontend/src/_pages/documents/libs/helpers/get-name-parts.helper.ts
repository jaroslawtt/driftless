type NameParts = {
  initials: string;
  shortName: string;
};

// How the sidebar footer shows a person: "Yaroslav Buhaievskyi" becomes
// "YB" in the avatar and "Yaroslav B." beside it. First and last words only,
// so a middle name does not widen either.
const getNameParts = (fullName: string): NameParts => {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  const first = words.at(0) ?? "";
  const last = words.length > 1 ? (words.at(-1) ?? "") : "";
  const firstInitial = first.charAt(0).toUpperCase();
  const lastInitial = last.charAt(0).toUpperCase();

  return {
    initials: `${firstInitial}${lastInitial}`,
    shortName: lastInitial ? `${first} ${lastInitial}.` : first,
  };
};

export { getNameParts };
