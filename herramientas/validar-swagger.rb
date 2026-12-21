# Valida los swagger.yaml de las lambdas: detecta descripciones partidas por una coma dentro de { } (clave falsa con valor nulo).
# Uso (desde lambdas-fuentes/): ruby herramientas/validar-swagger.rb   |   falla con error si algun YAML es invalido.
require 'yaml'
KW = %w[type format description nullable enum example minimum maximum minLength maxLength pattern items properties required additionalProperties allOf oneOf anyOf $ref multipleOf minItems maxItems uniqueItems exclusiveMinimum exclusiveMaximum default title minProperties]
# 1) claves con valor nulo y espacios; 2) en un objeto-esquema (tiene type/$ref/description), claves nulas que no sean palabras reservadas
def walk(o, path, out)
  case o
  when Hash
    esquema = o.key?('type') || o.key?('$ref') || (o.key?('description') && o.size <= 8)
    o.each do |k, v|
      if v.nil? && k.is_a?(String)
        sospechosa = k =~ /\s/ || (esquema && !KW.include?(k))
        out << [path, k] if sospechosa && !path.include?('/example')
      end
      walk(v, "#{path}/#{k}", out)
    end
  when Array then o.each_with_index { |v, i| walk(v, "#{path}[#{i}]", out) }
  end
end
total = 0
Dir["*/swagger.yaml"].sort.each do |f|
  out = []; d = YAML.safe_load(File.read(f)); walk(d, "", out)
  # ejemplos: tambien claves nulas con espacios
  ej = []; w2 = lambda { |o, p| case o when Hash then o.each { |k, v| ej << [p, k] if v.nil? && k.is_a?(String) && k =~ /\s/; w2.(v, "#{p}/#{k}") } when Array then o.each_with_index { |v, i| w2.(v, "#{p}[#{i}]") } end }
  w2.(d, "")
  n = (out + ej).uniq.size; total += n
  puts "#{f.ljust(28)} #{n.zero? ? 'OK' : n.to_s + ' sospechosas'}"
  (out + ej).uniq.each { |p, k| puts "     #{p.split('/').last(3).join('/')}: #{k.inspect[0,60]}" }
end
puts "TOTAL sospechosas: #{total}"
