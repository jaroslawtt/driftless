// Слот обязан что-то отдавать на маршрутах, которым полоса не назначена: без
// default.tsx жёсткая загрузка такого URL роняет маршрут целиком.
const AsideDefault = (): null => null;

export default AsideDefault;
