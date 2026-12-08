import jsep from "jsep";
import { parse } from "yaml";

const operators = {
  "+": (left, right) => left + right,
  "-": (left, right) => left - right,
  "*": (left, right) => left * right,
  "/": (left, right) => left / right,
};

const unsupported = () => new Error(
  "Use an arithmetic formula with price, charges, tax, math.Min or math.Max.",
);

function compile(node, { charges, tax }) {
  const values = { charges, tax };
  if (node.type === "Literal" && Number.isFinite(node.value)) {
    if (!/^(?:0|[1-9]\d*)(?:[.eE]|$)|^\./.test(node.raw)) throw unsupported();
    return { run: () => node.value, integer: !/[.eE]/.test(node.raw) };
  }
  if (node.type === "Identifier") {
    if (node.name === "price") return { run: (price) => price };
    if (Object.hasOwn(values, node.name)) return { run: () => values[node.name] };
  }
  if (node.type === "UnaryExpression" && ["+", "-"].includes(node.operator)) {
    const operand = compile(node.argument, values);
    return node.operator === "+" ? operand : {
      run: (price) => -operand.run(price),
      integer: operand.integer,
    };
  }
  if (node.type === "BinaryExpression" && Object.hasOwn(operators, node.operator)) {
    const left = compile(node.left, values);
    const right = compile(node.right, values);
    const integer = left.integer && right.integer;
    return {
      integer,
      run(price) {
        const result = operators[node.operator](left.run(price), right.run(price));
        return integer && node.operator === "/" ? Math.trunc(result) : result;
      },
    };
  }
  if (
    node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    !node.callee.computed &&
    node.callee.object.name === "math" &&
    ["Min", "Max"].includes(node.callee.property.name) &&
    node.arguments.length === 2
  ) {
    const [left, right] = node.arguments.map((argument) => compile(argument, values));
    const operation = node.callee.property.name === "Min" ? Math.min : Math.max;
    return { run: (price) => operation(left.run(price), right.run(price)) };
  }
  throw unsupported();
}

function evaluator(tariff) {
  let run;
  try {
    run = compile(jsep(tariff.formula), tariff).run;
  } catch {
    throw unsupported();
  }
  return (price) => {
    const value = run(tariff.fixedPrice ?? price);
    if (!Number.isFinite(value)) return null;
    const scaled = Math.abs(value) * 1e6;
    return Number.isFinite(scaled) ? Math.sign(value) * Math.round(scaled) / 1e6 : null;
  };
}

function readTariff(tariff) {
  if (!tariff || !["fixed", "template", "custom"].includes(tariff.type)) {
    throw new Error("Provide a fixed, template, or custom evcc tariff definition.");
  }
  if (tariff.chargesZones?.length || tariff.zones?.length) {
    throw new Error("Time-based tariff zones are not supported.");
  }
  const { charges = 0, tax = 0 } = tariff;
  const fixedPrice = tariff.type === "fixed" ? tariff.price : null;
  if (![charges, tax].every(Number.isFinite) ||
      (tariff.type === "fixed" && !Number.isFinite(fixedPrice))) {
    throw new Error("Price, charges and tax must be numbers.");
  }
  const formula = tariff.formula || "(price + charges) * (1 + tax)";
  if (typeof formula !== "string" || formula.length > 512) throw unsupported();
  const result = { formula, charges, tax, fixedPrice };
  const calculate = evaluator(result);
  if ([-0.1, 0, 0.1].some((price) => calculate(price) === null)) {
    throw new Error("The formula must return a finite price.");
  }
  return result;
}

export function importEvccTariffs(source) {
  let config;
  try {
    config = parse(source, { maxAliasCount: 0 });
  } catch {
    throw new Error("Paste valid evcc tariff YAML.");
  }
  const tariffs = config?.tariffs ?? config;
  if ((tariffs?.currency ?? config?.currency ?? "EUR") !== "EUR") {
    throw new Error("The Energy chart uses EUR tariffs.");
  }
  return Object.fromEntries(
    [["import", "grid"], ["export", "feedin"]].map(([mode, key]) => {
      try {
        return [mode, readTariff(tariffs?.[key])];
      } catch (error) {
        throw new Error(`${mode === "import" ? "Grid import" : "Grid export"}: ${error.message}`);
      }
    }),
  );
}

export function tariffCalculators(tariffs) {
  return {
    import: evaluator(tariffs.import),
    export: evaluator(tariffs.export),
  };
}
