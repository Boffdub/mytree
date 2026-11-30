// Keys must match the category keys that scripts/importQuestionsFromCsv.js
// writes into data/questions.js (see CATEGORY_KEYS there).
export const CATEGORY_INFO = {
  energy: { label: "Energy", icon: require("../assets/icons/Energy.png") },
  transportation: {
    label: "Transportation",
    icon: require("../assets/icons/Transportation.png"),
  },
  foodAgriculture: {
    label: "Food & Agriculture",
    icon: require("../assets/icons/Food_Agriculture.png"),
  },
  builtEnvironment: {
    label: "Built Environment",
    icon: require("../assets/icons/Built_Environment.png"),
  },
  circularEconomy: {
    label: "Circular Economy",
    icon: require("../assets/icons/Circular_Economy.png"),
  },
  fundamentals: {
    label: "Fundamentals",
    icon: require("../assets/icons/Fundamentals.png"),
  },
  scienceBiodiversity: {
    label: "Science & Biodiversity",
    icon: require("../assets/icons/Science_Biodiversity.png"),
  },
  popCulture: {
    label: "Pop Culture",
    icon: require("../assets/icons/Pop_Culture.png"),
  },
  carbonRemoval: {
    label: "Carbon Removal",
    icon: require("../assets/icons/Strategies_in_CDR.png"),
  },
};
